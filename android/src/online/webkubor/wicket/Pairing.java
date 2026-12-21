package online.webkubor.wicket;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;
import org.json.*;

/** One local connection. Trust is scoped to the ephemeral certificate shown on the Mac. */
final class Pairing implements Closeable {
    final String code = String.format(Locale.ROOT, "%06d", new SecureRandom().nextInt(1000000));
    private final Socket transport = new Socket();
    private SSLSocket socket;
    private volatile boolean cancelled;

    private static InetAddress localAddress(String host) throws IOException {
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) throw new IOException();
        byte[] raw = new byte[4];
        for (int i = 0; i < raw.length; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) throw new IOException();
            int value = Integer.parseInt(parts[i]);
            if (value > 255) throw new IOException();
            raw[i] = (byte)value;
        }
        InetAddress address = InetAddress.getByAddress(raw);
        if (!address.isSiteLocalAddress() && !address.isLinkLocalAddress()) throw new IOException();
        return address;
    }

    private static SSLSocketFactory pinned(String fingerprint) throws GeneralSecurityException {
        if (!fingerprint.matches("[0-9a-f]{64}")) throw new CertificateException();
        byte[] pin = new byte[32];
        for (int i = 0; i < pin.length; i++) {
            pin[i] = (byte)Integer.parseInt(fingerprint.substring(i*2, i*2+2), 16);
        }
        X509TrustManager trust = new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException {
                throw new CertificateException();
            }
            public void checkServerTrusted(X509Certificate[] chain, String type) throws CertificateException {
                if (chain == null || chain.length != 1) throw new CertificateException();
                chain[0].checkValidity();
                try {
                    byte[] actual = MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if (!MessageDigest.isEqual(pin, actual)) throw new CertificateException();
                } catch (NoSuchAlgorithmException e) { throw new CertificateException(e); }
            }
        };
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[]{trust}, null);
        return context.getSocketFactory();
    }

    List<Mail.Account> receive(String qr, Runnable connected) throws Exception {
        if (qr == null || qr.length() > 1024) throw new IOException();
        JSONObject source = new JSONObject(qr);
        if (!"wicket-pair-1".equals(source.getString("v"))) throw new IOException();
        InetAddress ip = localAddress(source.getString("host"));
        int port = source.getInt("port");
        String token = source.getString("token");
        if (port < 1024 || port > 65535 || !token.matches("[0-9a-f]{64}")) throw new IOException();
        SSLSocketFactory factory = pinned(source.getString("pin"));
        transport.connect(new InetSocketAddress(ip, port), 6000);
        socket = (SSLSocket)factory.createSocket(transport, ip.getHostAddress(), port, true);
        socket.setEnabledProtocols(android.os.Build.VERSION.SDK_INT >= 29
            ? new String[]{"TLSv1.3","TLSv1.2"} : new String[]{"TLSv1.2"});
        socket.setSoTimeout(8000);
        socket.startHandshake();
        socket.setSoTimeout(120000);
        String request = new JSONObject().put("token",token).put("code",code).toString();
        send(request);
        connected.run();
        BufferedInputStream in = new BufferedInputStream(socket.getInputStream());
        byte[] bytes = new byte[128 * 1024];
        try {
            for (int i=0; i<bytes.length && !cancelled; i++) {
                int b=in.read();
                if (b<0) break;
                if (b=='\n') return parse(new String(bytes,0,i,StandardCharsets.UTF_8));
                bytes[i]=(byte)b;
            }
            throw new IOException();
        } finally { Arrays.fill(bytes,(byte)0); }
    }

    static List<Mail.Account> parse(String reply) throws Exception {
        JSONObject data = new JSONObject(reply);
        if (data.has("error")) throw new SecurityException();
        JSONArray rows = data.getJSONArray("accounts");
        if (rows.length()==0 || rows.length()>100) throw new IOException();
        Set<String> seen = new HashSet<>();
        List<Mail.Account> result = new ArrayList<>();
        for (int i=0; i<rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            if (!(row.get("email") instanceof String) || !(row.get("password") instanceof String))
                throw new IOException();
            String email = row.getString("email").toLowerCase(Locale.ROOT);
            String domain = MainActivity.host(email);
            String appCode = row.getString("password");
            if (domain==null || !seen.add(email) || appCode.trim().isEmpty()
                || appCode.length()>1024 || appCode.matches("(?s).*\\p{Cntrl}.*")) throw new IOException();
            // Never use incoming server names or ports, including when updating an account.
            result.add(new Mail.Account(email,appCode,"imap."+domain,"smtp."+domain));
        }
        return result;
    }

    private void send(String value) throws IOException {
        OutputStream out=socket.getOutputStream();
        out.write((value+"\n").getBytes(StandardCharsets.UTF_8));
        out.flush();
    }

    void acknowledge() throws IOException { send("OK"); }

    @Override public void close() {
        cancelled=true;
        try { transport.close(); } catch(IOException ignored) {}
    }
}
