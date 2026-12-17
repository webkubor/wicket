import json
import tempfile
import unittest
from email.message import EmailMessage
from io import BytesIO
from pathlib import Path
from unittest.mock import MagicMock, patch

from test_wicket import load_module


class AttachmentTests(unittest.TestCase):
    def setUp(self):
        self.w = load_module()
        self.files = self.w.wicket_attachments
        self.acc = {"key": "me@example.org", "channel": "imap"}
        self.conn = MagicMock()
        self.conn.list.return_value = ("OK", [b'() "/" "INBOX"', b'(\\Noselect) "/" "folder"', b'() "/" "Sent"'])
        self.conn.select.return_value = ("OK", [b"1"])
        self.w.ImapSession = MagicMock()
        self.w.ImapSession.return_value.__enter__.return_value = self.conn
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        home = patch.object(Path, "home", return_value=self.root)
        home.start()
        self.addCleanup(home.stop)

    def test_lark_filtered_metadata_only_and_batch_order(self):
        self.acc.update(channel="lark", lark_profile="team")
        rows = [{"message_id": "a", "subject": "first"}, {"message_id": "b"}]
        self.w.run_lark = MagicMock(side_effect=[
            {"messages": rows, "has_more": True, "page_token": "next"},
            {"messages": [{"message_id": "b", "attachments": [{"id": "inline", "is_inline": True}]},
                          {"message_id": "a", "attachments": [{"id": "f", "filename": "doc.pdf"}],
                           "label_ids": ["UNREAD"], "body_html": "private"}]}])
        page = self.files.scan(self.w, self.acc, "from")
        self.assertEqual((page["cursor"], page["scanned"]), ("next", 2))
        mail, = page["messages"]
        self.assertEqual((mail["subject"], mail["uid"], mail["read"]), ("first", "a", False))
        self.assertNotIn("body_html", mail)
        self.assertEqual(mail["attachments"], [{"id": "f", "filename": "doc.pdf"}])
        first, second = self.w.run_lark.call_args_list
        self.assertEqual(first.args[1], "team")
        self.assertIn("from", first.args[0])
        self.assertEqual(json.loads(first.args[0][first.args[0].index("--filter") + 1]), {"has_attachment": True})
        self.assertEqual(json.loads(second.args[0][-1]), {"format": "metadata", "message_ids": ["a", "b"]})

    def test_imap_bodystructure_handles_literals_nested_parts_and_read_only_folders(self):
        self.conn.uid.side_effect = [
            ("OK", [b"2"]),
            ("OK", [(b'1 (UID 2 BODYSTRUCTURE (("TEXT" "PLAIN" NIL NIL NIL "7BIT" 10 1)'
                     b'(("IMAGE" "PNG" NIL NIL NIL "BASE64" 55 NIL ("INLINE" ("FILENAME" "logo.png")))'
                     b'("APPLICATION" "PDF" ("NAME" "ignored") NIL NIL "BASE64" 22 NIL ("ATTACHMENT" ("FILENAME" {8}',
                     b"test.pdf"), b'))) "MIXED") "MIXED"))']),
            ("OK", [(b'1 (UID 2 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM SUBJECT)] {12}', b"Subject: A\r\n"), b")"]),
            ("OK", [b""]),
        ]
        page = self.files.scan(self.w, self.acc)
        mail, = page["messages"]
        self.assertEqual(mail["attachments"], [{"id": "2.2", "filename": "test.pdf"}])
        self.assertEqual(mail["subject"], "A")
        self.assertEqual(self.files.scan(self.w, self.acc, page["cursor"])["cursor"], "")
        self.assertEqual([call.args[0] for call in self.conn.select.call_args_list], ['"INBOX"', '"Sent"'])
        self.assertTrue(all(call.kwargs["readonly"] for call in self.conn.select.call_args_list))
        self.assertIn("BODY.PEEK[HEADER", self.conn.uid.call_args_list[2].args[-1])

    def test_gmail_search_keeps_inbox_separate_from_all_mail(self):
        self.acc["gmail"] = True
        self.conn.list.return_value = ("OK", [b'() "/" "INBOX"', b'(\\All) "/" "All"', b'(\\Sent) "/" "Sent"'])
        self.conn.uid.return_value = ("OK", [b""])
        page = self.files.scan(self.w, self.acc)
        self.assertEqual(self.files.scan(self.w, self.acc, page["cursor"])["cursor"], "")
        self.assertEqual([c.args[-1] for c in self.conn.uid.call_args_list], ['"has:attachment"', '"has:attachment -in:inbox"'])

    def test_mime_id_and_rfc2231_filename_match_open_message(self):
        msg = EmailMessage()
        msg.set_content("body")
        msg.add_alternative("<p>body</p>", subtype="html")
        msg.add_attachment(b"x", maintype="application", subtype="pdf", filename="中文.pdf")
        structure = [["TEXT", "PLAIN", "NIL"], ["APPLICATION", "PDF", "NIL", "NIL", "NIL", "BASE64", "8",
                      "NIL", ["ATTACHMENT", ["FILENAME*", "utf-8''%E4%B8%AD%E6%96%87.pdf"]]], "MIXED"]
        expected = [{"id": "2", "filename": "中文.pdf"}]
        self.assertEqual(self.files.imap_attachments(msg), expected)
        self.assertEqual(list(self.files._structure_files(structure)), expected)

    def test_imap_download_only_requested_part_preserves_existing_file(self):
        self.conn.uid.return_value = ("OK", [
            (b"1 (UID 2 BODY[3.MIME] {99}", b'Content-Disposition: attachment; filename="doc.pdf"\r\n'
                                             b'Content-Transfer-Encoding: base64\r\n'),
            (b" BODY[3] {4}", b"eHl6"), b")"])
        folder = self.root / "Downloads"
        folder.mkdir()
        (folder / "doc.pdf").write_bytes(b"existing")
        name = self.files.download(self.w, self.acc, "2", "Sent", "3", "../wrong.pdf")
        self.assertEqual(name, "doc (1).pdf")
        self.assertEqual((folder / name).read_bytes(), b"xyz")
        self.assertEqual((folder / "doc.pdf").read_bytes(), b"existing")
        self.conn.select.assert_called_once_with('"Sent"', readonly=True)
        self.conn.uid.assert_called_once_with("FETCH", "2", "(UID BODY.PEEK[3.MIME] BODY.PEEK[3])")
        with self.assertRaises(self.w.WicketError):
            self.files.download(self.w, self.acc, "2", "Sent", "3] BODY[]", "")
        self.assertEqual(self.conn.uid.call_count, 1)

    def test_agently_filters_first_and_does_not_store_links_or_body(self):
        self.acc["channel"] = "agently"
        self.w.run_agently = MagicMock(side_effect=[
            {"data": [{"message_id": "msg_a"}], "pagination": {"has_more": True, "next_cursor": "next"}},
            {"body": "private", "attachments": [{"attachment_id": "att_a", "filename": "doc.pdf"},
                                                {"download_url": "private", "filename": "big.zip"}]}])
        page = self.files.scan(self.w, self.acc)
        self.assertNotIn("private", json.dumps(page))
        self.assertEqual(page["cursor"], "next")
        self.assertIn("--has-attachments", self.w.run_agently.call_args_list[0].args[0])
        self.assertEqual(page["messages"][0]["attachments"][0]["id"], "att_a")
        with self.assertRaises(self.w.WicketError):
            self.files.download(self.w, self.acc, "msg_a", "INBOX", "large:1")

    def test_missing_cursor_or_filter_data_does_not_complete_scan(self):
        self.acc.update(channel="lark", lark_profile="team")
        for response in ({}, {"messages": [], "has_more": True, "page_token": ""}):
            self.w.run_lark = MagicMock(return_value=response)
            with self.assertRaises(self.w.WicketError):
                self.files.scan(self.w, self.acc)

    def test_agently_download_uses_isolated_directory_and_server_filename(self):
        self.acc["channel"] = "agently"

        def run(args, cwd):
            self.assertEqual(args, ["attachment", "+download", "--msg", "msg_a", "--att", "att_b"])
            (Path(cwd) / "safe.pdf").write_bytes(b"xyz")
            return {"saved_to": "./safe.pdf", "size": 3}

        self.w.run_agently = run
        name = self.files.download(self.w, self.acc, "msg_a", "INBOX", "att_b", "wrong.txt")
        self.assertEqual(name, "safe.pdf")
        self.assertEqual((self.root / "Downloads" / name).read_bytes(), b"xyz")

    def test_truncated_download_leaves_no_file(self):
        with self.assertRaises(self.w.WicketError):
            self.files.save_stream(self.w.WicketError, "../name", BytesIO(b"x"), "100")
        self.assertEqual(list((self.root / "Downloads").iterdir()), [])

    def test_preview_uses_private_copy_and_never_registers_a_download(self):
        self.conn.uid.return_value = ("OK", [
            (b"1 (UID 2 BODY[3.MIME] {99}", b'Content-Disposition: attachment; filename="doc.PDF"\r\n'),
            (b" BODY[3] {4}", b"%PDF"), b")"])
        def inspect(error, path, temporary):
            self.assertTrue(temporary)
            self.assertEqual(path.read_bytes(), b"%PDF")
            self.assertEqual(path.parent.stat().st_mode & 0o777, 0o700)
            path.unlink()
            path.parent.rmdir()
        with patch.object(self.files, "quicklook", side_effect=inspect) as viewer:
            self.files.preview(self.w, self.acc, "2", "Sent", "3")
            viewer.assert_called_once()
        self.assertFalse((self.root / "Downloads").exists())

    def test_failed_preview_cleans_up_and_rejects_unsupported_types(self):
        folder = self.root / "preview"
        folder.mkdir()
        (folder / "file.command").write_bytes(b"invalid")
        with patch.object(tempfile, "mkdtemp", return_value=str(folder)), \
                patch.object(self.files, "download", return_value="file.command"), \
                patch.object(self.files.subprocess, "Popen") as launch:
            with self.assertRaises(self.w.WicketError):
                self.files.preview(self.w, self.acc, "2", "Sent", "3")
            launch.assert_not_called()
        self.assertFalse(folder.exists())

    def test_local_preview_never_passes_cleanup_command(self):
        file = self.root / "report ' 1.XLSX"
        file.write_bytes(b"sample")
        with patch.object(self.files.sys, "platform", "darwin"), patch.object(self.files.subprocess, "Popen") as start:
            start.return_value.wait.return_value = 0
            self.files.quicklook(self.w.WicketError, file)
            self.assertEqual(start.call_args.args[0], ["/usr/bin/qlmanage", "-p", str(file)])
        self.assertTrue(file.exists())
