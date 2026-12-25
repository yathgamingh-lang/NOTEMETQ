using System.Diagnostics;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;

namespace NOTEMETQ.Spatial.Identity;

/// <summary>
/// One-time website code exchange for this Windows user. The long-lived token is protected by Windows DPAPI
/// and bound to a random installation ID; the app can still start offline until the local session expires.
/// </summary>
public static class SessionGate
{
    const string Api = "https://notemetq.onrender.com/api/desktop/session/";
    const string Website = "https://notemetq-portal.onrender.com/account.html";
    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(90) };
    static readonly byte[] Entropy = Encoding.UTF8.GetBytes("NOTEMETQ desktop session v1");
    static string Folder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ");
    static string SessionFile => Path.Combine(Folder, "desktop-session.bin");
    static string DeviceFile => Path.Combine(Folder, "device-id.txt");

    sealed record SavedSession(string Token, string DeviceId, DateTimeOffset ExpiresAt, DateTimeOffset LastValidatedAt);

    public static bool EnsureAuthenticated()
    {
        var device = GetDeviceId();
        var saved = Load();
        if (saved != null && saved.DeviceId == device && saved.ExpiresAt > DateTimeOffset.UtcNow)
        {
            var state = Validate(saved, device);
            if (state == true) { Save(saved with { LastValidatedAt = DateTimeOffset.UtcNow }); return true; }
            if (state == null && DateTimeOffset.UtcNow - saved.LastValidatedAt <= TimeSpan.FromDays(7)) return true; // Allow a short offline grace period, but don't ignore revocation forever.
            DeleteSession();
        }
        else if (saved != null) DeleteSession();

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using var window = new SessionCodeWindow(device);
        return window.ShowDialog() == DialogResult.OK;
    }

    static string GetDeviceId()
    {
        Directory.CreateDirectory(Folder);
        try
        {
            var old = File.Exists(DeviceFile) ? File.ReadAllText(DeviceFile).Trim() : "";
            if (Guid.TryParseExact(old, "N", out _)) return old;
        }
        catch { }
        var id = Guid.NewGuid().ToString("N");
        File.WriteAllText(DeviceFile, id);
        return id;
    }

    static SavedSession? Load()
    {
        try
        {
            if (!File.Exists(SessionFile)) return null;
            var bytes = ProtectedData.Unprotect(File.ReadAllBytes(SessionFile), Entropy, DataProtectionScope.CurrentUser);
            return JsonSerializer.Deserialize<SavedSession>(Encoding.UTF8.GetString(bytes));
        }
        catch (Exception e) when (e is IOException or CryptographicException or JsonException or UnauthorizedAccessException) { return null; }
    }

    static void Save(SavedSession session)
    {
        Directory.CreateDirectory(Folder);
        var plain = JsonSerializer.SerializeToUtf8Bytes(session);
        var protectedBytes = ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser);
        var temp = SessionFile + ".tmp";
        File.WriteAllBytes(temp, protectedBytes);
        File.Move(temp, SessionFile, true);
        CryptographicOperations.ZeroMemory(plain);
    }

    static void DeleteSession()
    {
        try { if (File.Exists(SessionFile)) File.Delete(SessionFile); } catch { }
    }

    static bool? Validate(SavedSession session, string deviceId)
    {
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, Api + "validate");
            request.Headers.Authorization = new("Bearer", session.Token);
            request.Content = new StringContent(JsonSerializer.Serialize(new { deviceId }), Encoding.UTF8, "application/json");
            using var response = Http.SendAsync(request).GetAwaiter().GetResult();
            if (response.StatusCode == System.Net.HttpStatusCode.Unauthorized || response.StatusCode == System.Net.HttpStatusCode.Forbidden) return false;
            if (!response.IsSuccessStatusCode) return null;
            using var doc = JsonDocument.Parse(response.Content.ReadAsStringAsync().GetAwaiter().GetResult());
            return doc.RootElement.TryGetProperty("valid", out var valid) && valid.GetBoolean();
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException) { return null; }
    }

    internal static async Task Redeem(string code, string deviceId)
    {
        var body = JsonSerializer.Serialize(new { code, deviceId, deviceName = Environment.MachineName });
        using var response = await Http.PostAsync(Api + "redeem", new StringContent(body, Encoding.UTF8, "application/json"));
        var raw = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(raw);
        if (!response.IsSuccessStatusCode)
        {
            var message = doc.RootElement.TryGetProperty("message", out var m) ? m.GetString() : null;
            throw new InvalidOperationException(message ?? "Session login failed.");
        }
        var token = doc.RootElement.GetProperty("token").GetString();
        var expiry = doc.RootElement.GetProperty("expiresAt").GetDateTimeOffset();
        if (string.IsNullOrWhiteSpace(token) || expiry <= DateTimeOffset.UtcNow) throw new InvalidDataException("The server returned an invalid session.");
        Save(new SavedSession(token, deviceId, expiry, DateTimeOffset.UtcNow));
    }

    sealed class SessionCodeWindow : Form
    {
        readonly string _device;
        readonly TextBox _code = new() { MaxLength = 14, CharacterCasing = CharacterCasing.Upper, Font = new Font("Consolas", 19, FontStyle.Bold), TextAlign = HorizontalAlignment.Center, BorderStyle = BorderStyle.FixedSingle, BackColor = Color.FromArgb(17, 21, 30), ForeColor = Color.White };
        readonly Label _status = new() { AutoSize = false, Height = 42, ForeColor = Color.FromArgb(157, 169, 190) };
        readonly Button _login = new() { Text = "Verify session & continue", Width = 240, Height = 42, FlatStyle = FlatStyle.Flat, BackColor = Color.FromArgb(104, 232, 255), ForeColor = Color.FromArgb(7, 10, 16), Font = new Font("Segoe UI", 10, FontStyle.Bold) };

        public SessionCodeWindow(string device)
        {
            _device = device;
            Text = "NOTEMETQ · Session login";
            ClientSize = new Size(520, 350); MinimumSize = new Size(520, 350); MaximumSize = new Size(520, 350);
            FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(8, 10, 15); ForeColor = Color.White;
            Controls.Add(new Label { Text = "NOTEMETQ", Left = 32, Top = 24, AutoSize = true, ForeColor = Color.FromArgb(104, 232, 255), Font = new Font("Segoe UI", 10, FontStyle.Bold) });
            Controls.Add(new Label { Text = "Sign in with your session code", Left = 32, Top = 58, AutoSize = true, ForeColor = Color.White, Font = new Font("Segoe UI Semibold", 20) });
            Controls.Add(new Label { Text = "Generate a one-time code from your NOTEMETQ website account.", Left = 34, Top = 100, AutoSize = true, ForeColor = Color.FromArgb(157, 169, 190), Font = new Font("Segoe UI", 9) });
            _code.SetBounds(34, 142, 452, 52); Controls.Add(_code);
            _login.SetBounds(34, 210, 452, 44); Controls.Add(_login);
            _status.SetBounds(34, 264, 452, 42); Controls.Add(_status);
            var web = new LinkLabel { Text = "Open NOTEMETQ Account →", Left = 34, Top = 314, AutoSize = true, LinkColor = Color.FromArgb(104, 232, 255), ActiveLinkColor = Color.White };
            web.LinkClicked += (_, _) => Process.Start(new ProcessStartInfo(Website) { UseShellExecute = true });
            Controls.Add(web);
            _login.Click += async (_, _) => await Login();
            AcceptButton = _login;
        }

        async Task Login()
        {
            var code = new string(_code.Text.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
            if (code.Length != 10) { _status.Text = "Enter the complete 10-character code from your website account."; return; }
            _login.Enabled = false; _status.Text = "Verifying code securely…";
            try { await SessionGate.Redeem(code, _device); DialogResult = DialogResult.OK; Close(); }
            catch (Exception e) { _status.Text = e.Message; }
            finally { _login.Enabled = true; }
        }
    }
}
