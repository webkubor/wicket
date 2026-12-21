package online.webkubor.wicket;

import android.text.Html;
import com.sun.mail.imap.IMAPSSLStore;
import com.sun.mail.smtp.SMTPSSLTransport;
import java.io.IOException;
import java.util.*;
import javax.mail.*;
import javax.mail.internet.*;

final class Mail {
    // Android packaging may omit JavaMail's META-INF/mailcap.
    static {
        javax.activation.MailcapCommandMap map = new javax.activation.MailcapCommandMap();
        map.addMailcap("text/plain;; x-java-content-handler=com.sun.mail.handlers.text_plain");
        map.addMailcap("multipart/*;; x-java-content-handler=com.sun.mail.handlers.multipart_mixed");
        javax.activation.CommandMap.setDefaultCommandMap(map);
    }

    static final class Account {
        final String email, password, imap, smtp;

        Account(String email, String password, String imap, String smtp) {
            this.email = email;
            this.password = password;
            this.imap = imap;
            this.smtp = smtp;
        }
    }

    static final class Item {
        final long uid, time;
        final String from, address, subject;
        final boolean unread;

        Item(long uid, long time, String from, String address, String subject, boolean unread) {
            this.uid = uid;
            this.time = time;
            this.from = from;
            this.address = address;
            this.subject = subject;
            this.unread = unread;
        }
    }

    private static Session session(String protocol) {
        Properties props = new Properties();
        String key = "mail." + protocol + ".";
        props.setProperty(key + "ssl.checkserveridentity", "true");
        props.setProperty(key + "connectiontimeout", "12000");
        props.setProperty(key + "timeout", "20000");
        props.setProperty(key + "writetimeout", "20000");
        props.setProperty("mail.smtps.auth", "true");
        props.setProperty("mail.smtps.localhost", "localhost");
        return Session.getInstance(props);
    }

    private interface Query<T> {
        T run(Folder inbox, UIDFolder ids) throws Exception;
    }

    private static <T> T query(Account a, Query<T> action) throws Exception {
        try (IMAPSSLStore store = new IMAPSSLStore(session("imaps"), null)) {
            store.connect(a.imap, 993, a.email, a.password);
            if (store.hasCapability("ID")) {
                store.id(Collections.singletonMap("name", "Wicket"));
            }
            Folder inbox = store.getFolder("INBOX");
            inbox.open(Folder.READ_ONLY);
            try {
                return action.run(inbox, (UIDFolder) inbox);
            } finally {
                inbox.close(false);
            }
        }
    }

    static List<Item> list(Account a) throws Exception {
        return query(a, (inbox, ids) -> {
            List<Item> result = new ArrayList<>();
            int count = inbox.getMessageCount();
            if (count == 0) return result;
            Message[] messages = inbox.getMessages(Math.max(1, count - 49), count);
            FetchProfile profile = new FetchProfile();
            profile.add(FetchProfile.Item.ENVELOPE);
            profile.add(FetchProfile.Item.FLAGS);
            profile.add(UIDFolder.FetchProfileItem.UID);
            inbox.fetch(messages, profile);
            for (int i = messages.length - 1; i >= 0; i--) {
                Message msg = messages[i];
                if (msg.isExpunged()) continue;
                Address[] senders = msg.getFrom();
                InternetAddress sender = senders != null && senders.length > 0
                        && senders[0] instanceof InternetAddress ? (InternetAddress) senders[0] : null;
                String address = sender == null ? "" : Objects.toString(sender.getAddress(), "");
                String name = sender == null ? "" : Objects.toString(sender.getPersonal(), "");
                Date date = msg.getReceivedDate();
                if (date == null) date = msg.getSentDate();
                result.add(new Item(ids.getUID(msg), date == null ? 0 : date.getTime(),
                        name.isEmpty() ? address : name, address, Objects.toString(msg.getSubject(), ""),
                        !msg.isSet(Flags.Flag.SEEN)));
            }
            return result;
        });
    }

    static String read(Account a, long uid) throws Exception {
        return query(a, (inbox, ids) -> {
            Message msg = ids.getMessageByUID(uid);
            if (msg == null) throw new MessageRemovedException();
            return body(msg, 0).trim();
        });
    }

    private static String body(Part part, int depth) throws Exception {
        if (depth > 10 || Part.ATTACHMENT.equalsIgnoreCase(part.getDisposition())) return "";
        if (part.isMimeType("multipart/*")) {
            Multipart parts = (Multipart) part.getContent();
            for (int i = 0; i < parts.getCount(); i++) {
                String text = body(parts.getBodyPart(i), depth + 1);
                if (!text.trim().isEmpty()) return text;
            }
            return "";
        }
        if (!part.isMimeType("text/plain") && !part.isMimeType("text/html")) return "";
        ContentType type = new ContentType(part.getContentType());
        String charset = Objects.toString(type.getParameter("charset"), "UTF-8");
        try (java.io.Reader reader = new java.io.InputStreamReader(part.getInputStream(),
                MimeUtility.javaCharset(charset))) {
            StringBuilder text = new StringBuilder();
            char[] chars = new char[4096];
            for (int n; (n = reader.read(chars)) != -1;) {
                if (text.length() + n > 524288) throw new IOException("Message too large");
                text.append(chars, 0, n);
            }
            if (part.isMimeType("text/plain")) return text.toString();
            return Html.fromHtml(text.toString(), Html.FROM_HTML_MODE_COMPACT).toString();
        }
    }

    private static InternetAddress mailbox(String value) throws AddressException {
        if (value.contains("\r") || value.contains("\n")) throw new AddressException();
        InternetAddress address = new InternetAddress(value, true);
        if (address.isGroup()) throw new AddressException();
        address.validate();
        return address;
    }

    static void send(Account a, String to, String subject, String body) throws Exception {
        if (subject.contains("\r") || subject.contains("\n")) throw new IllegalArgumentException();
        Session session = session("smtps");
        MimeMessage msg = new MimeMessage(session);
        msg.setFrom(mailbox(a.email));
        msg.setRecipient(Message.RecipientType.TO, mailbox(to));
        msg.setSubject(subject, "UTF-8");
        msg.setText(body, "UTF-8");
        msg.saveChanges();
        try (SMTPSSLTransport smtp = new SMTPSSLTransport(session, null)) {
            smtp.connect(a.smtp, 465, a.email, a.password);
            smtp.sendMessage(msg, msg.getAllRecipients());
        }
    }
}
