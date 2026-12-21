package online.webkubor.wicket;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;

final class Vault {
    private static final String STORE = "AndroidKeyStore";
    private static final String ALIAS = "wicket.accounts.v1";
    private static final int IV_BYTES = 12;

    private static AtomicFile storage(Context context) {
        return new AtomicFile(new File(context.getNoBackupFilesDir(), ALIAS));
    }

    private static KeyStore store() throws Exception {
        KeyStore keys = KeyStore.getInstance(STORE);
        keys.load(null);
        return keys;
    }

    private static SecretKey key(boolean create) throws Exception {
        SecretKey existing = (SecretKey) store().getKey(ALIAS, null);
        if (existing != null) return existing;
        if (!create) throw new IOException("Account key unavailable");
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build());
        return generator.generateKey();
    }

    static synchronized List<Mail.Account> load(Context context) throws Exception {
        List<Mail.Account> result = new ArrayList<>();
        AtomicFile file = storage(context);
        byte[] data;
        try {
            data = file.readFully();
        } catch (FileNotFoundException missing) {
            if (file.getBaseFile().exists()) throw missing;
            return result;
        }
        if (data.length < IV_BYTES + 16) throw new IOException("Incomplete account file");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, data, 0, IV_BYTES));
        byte[] plain = cipher.doFinal(data, IV_BYTES, data.length - IV_BYTES);
        try {
            JSONArray rows = new JSONArray(new String(plain, StandardCharsets.UTF_8));
            for (int i = 0; i < rows.length(); i++) {
                JSONArray row = rows.getJSONArray(i);
                result.add(new Mail.Account(row.getString(0), row.getString(1),
                        row.getString(2), row.getString(3)));
            }
            return result;
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    // The active account is first. Keep the caller's ordering across restarts.
    static synchronized void save(Context context, List<Mail.Account> accounts) throws Exception {
        AtomicFile file = storage(context);
        if (accounts.isEmpty()) {
            file.delete();
            if (file.getBaseFile().exists()) throw new IOException("Account removal failed");
            store().deleteEntry(ALIAS);
            return;
        }
        JSONArray rows = new JSONArray();
        for (Mail.Account a : accounts) {
            rows.put(new JSONArray().put(a.email).put(a.password).put(a.imap).put(a.smtp));
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] iv = cipher.getIV();
        if (iv.length != IV_BYTES) throw new IOException("Unsupported IV length");
        byte[] plain = rows.toString().getBytes(StandardCharsets.UTF_8);
        byte[] encrypted;
        try {
            encrypted = cipher.doFinal(plain);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
        FileOutputStream out = file.startWrite();
        try {
            out.write(iv);
            out.write(encrypted);
            out.getFD().sync();
            file.finishWrite(out);
        } catch (Exception error) {
            file.failWrite(out);
            throw error;
        }
        // Some Android versions only log a failed atomic rename.
        byte[] saved = file.readFully();
        if (saved.length != IV_BYTES + encrypted.length
                || !Arrays.equals(iv, Arrays.copyOf(saved, IV_BYTES))
                || !Arrays.equals(encrypted, Arrays.copyOfRange(saved, IV_BYTES, saved.length))) {
            throw new IOException("Account save failed");
        }
    }
}
