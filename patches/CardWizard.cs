using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.Text;
using System.Text.Json;
using QRCoder;
using System.Windows.Forms;
using WinPanel = System.Windows.Forms.Panel;

namespace NOTEMETQ.Spatial.Identity;

public sealed class IdentityCard
{
    public string CardId { get; set; } = Guid.NewGuid().ToString("N");
    public string Name { get; set; } = "";
    public int Age { get; set; }
    public string Hobby { get; set; } = "";
    public string School { get; set; } = "";
    public string Zodiac { get; set; } = "";
    public string SignaturePath { get; set; } = "";
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Runs once for each Windows user. The card stays local; its QR carries the shareable card data.</summary>
public static class CardWizard
{
    public const string Website = "https://notemetq-portal.onrender.com/";
    static string Folder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ");
    public static string CardFile => Path.Combine(Folder, "identity-card.json");

    public static bool EnsureCreated()
    {
        try
        {
            if (File.Exists(CardFile))
            {
                var old = JsonSerializer.Deserialize<IdentityCard>(File.ReadAllText(CardFile));
                if (old is { Name.Length: > 0, SignaturePath.Length: > 0 }) return true;
            }
        }
        catch { /* A damaged or incomplete first-run file is recreated below. */ }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using var wizard = new CardWizardWindow();
        return wizard.ShowDialog() == DialogResult.OK;
    }

    internal static string ShareUrl(IdentityCard card)
    {
        var data = new
        {
            cardId = card.CardId,
            name = card.Name,
            age = card.Age,
            hobby = card.Hobby,
            school = card.School,
            zodiac = card.Zodiac,
            signaturePath = card.SignaturePath,
            organization = "NOTQSHO",
            developer = "Yatharth Shrivastava (NOTEMETQ)"
        };
        var json = JsonSerializer.Serialize(data);
        var token = Convert.ToBase64String(Encoding.UTF8.GetBytes(json)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return Website + "#card=" + token;
    }
}

sealed class CardWizardWindow : Form
{
    static readonly Color Ground = Color.FromArgb(8, 10, 15), PanelInk = Color.FromArgb(17, 21, 30), Line = Color.FromArgb(42, 51, 66), White = Color.FromArgb(242, 246, 252), Muted = Color.FromArgb(150, 161, 180), Cyan = Color.FromArgb(100, 224, 255), Violet = Color.FromArgb(158, 132, 255);
    readonly TextBox _name = Field(), _hobby = Field(), _school = Field();
    readonly NumericUpDown _age = new() { Minimum = 1, Maximum = 120, Value = 18, BackColor = PanelInk, ForeColor = White, BorderStyle = BorderStyle.FixedSingle, Font = new Font("Segoe UI", 11) };
    readonly ComboBox _zodiac = new() { DropDownStyle = ComboBoxStyle.DropDownList, BackColor = PanelInk, ForeColor = White, FlatStyle = FlatStyle.Flat, Font = new Font("Segoe UI", 11) };
    readonly SignaturePad _signature = new();
    readonly PictureBox _qr = new() { SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.White, BorderStyle = BorderStyle.FixedSingle };
    readonly Label _step = new() { AutoSize = true, ForeColor = Muted, Font = new Font("Segoe UI", 9) };
    readonly Button _back = ButtonOf("Back", false), _next = ButtonOf("Continue", true), _print = ButtonOf("Print card", false), _finish = ButtonOf("Finish & open NOTEMETQ", true);
    readonly WinPanel _front = new() { BackColor = Ground }, _reverse = new() { BackColor = Ground };
    readonly WinPanel _header = new() { Dock = DockStyle.Top, Height = 92, BackColor = Color.FromArgb(11, 15, 23) };
    readonly WinPanel _footer = new() { Dock = DockStyle.Bottom, Height = 76, BackColor = Color.FromArgb(11, 15, 23) };
    readonly Dictionary<Control, (Rectangle Bounds, float FontSize)> _headerLayout = new(), _footerLayout = new(), _frontLayout = new(), _reverseLayout = new();
    bool _layoutReady;
    readonly CardPreview _preview = new();
    IdentityCard? _card; string _shareUrl = ""; Bitmap? _qrBitmap; int _page; bool _saved;

    public CardWizardWindow()
    {
        Text = "NOTEMETQ — Personal Identity"; ClientSize = new Size(1440, 900); MinimumSize = new Size(900, 620); BackColor = Ground; ForeColor = White; Font = new Font("Segoe UI", 10); FormBorderStyle = FormBorderStyle.Sizable; MaximizeBox = true; MinimizeBox = false; StartPosition = FormStartPosition.CenterScreen; WindowState = FormWindowState.Maximized;
        _name.MaxLength = 48; _hobby.MaxLength = 40; _school.MaxLength = 50;
        _zodiac.Items.AddRange(["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"]); _zodiac.SelectedIndex = 0;
        var header = _header; Controls.Add(header);
        var logo = new Label { Text = "N", Left = 24, Top = 18, Width = 42, Height = 42, TextAlign = ContentAlignment.MiddleCenter, BackColor = Cyan, ForeColor = Ground, Font = new Font("Segoe UI", 21, FontStyle.Bold) }; header.Controls.Add(logo);
        header.Controls.Add(new Label { Text = "NOTEMETQ  /  PERSONAL IDENTITY", Left = 82, Top = 16, AutoSize = true, ForeColor = Cyan, Font = new Font("Segoe UI", 9, FontStyle.Bold) });
        header.Controls.Add(new Label { Text = "Create your card", Left = 82, Top = 38, AutoSize = true, ForeColor = White, Font = new Font("Segoe UI Semibold", 19) });
        header.Controls.Add(new Label { Text = "DEVELOPER  YATHARTH SHRIVASTAVA (NOTEMETQ)     ·     ORGANIZATION  NOTQSHO", Left = 470, Top = 38, AutoSize = true, ForeColor = Muted, Font = new Font("Segoe UI", 8) });
        _front.SetBounds(24, 108, 1392, 700); _reverse.SetBounds(24, 108, 1392, 700);
        _front.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
        _reverse.Anchor = AnchorStyles.Top | AnchorStyles.Bottom | AnchorStyles.Left | AnchorStyles.Right;
        Controls.Add(_front); Controls.Add(_reverse);
        BuildFront(); BuildBack();
        var footer = _footer; Controls.Add(footer);
        _step.SetBounds(26, 22, 340, 22); footer.Controls.Add(_step);
        _back.SetBounds(400, 13, 82, 38); _next.SetBounds(610, 13, 130, 38); _print.SetBounds(500, 13, 104, 38); _finish.SetBounds(748, 13, 150, 38);
        footer.Controls.AddRange([_back, _next, _print, _finish]);
        _back.Click += (_, _) => ShowPage(0); _next.Click += (_, _) => { if (ValidateFront()) { MakeCard(); ShowPage(1); } }; _print.Click += (_, _) => PrintCard(); _finish.Click += (_, _) => SaveAndFinish();
        _signature.Changed += (_, _) => RefreshQr();
        _name.TextChanged += (_, _) => _preview.Invalidate(); _hobby.TextChanged += (_, _) => _preview.Invalidate(); _school.TextChanged += (_, _) => _preview.Invalidate(); _age.ValueChanged += (_, _) => _preview.Invalidate(); _zodiac.SelectedIndexChanged += (_, _) => _preview.Invalidate();
        ShowPage(0);
        Shown += (_, _) => { CaptureLayouts(); ApplyLayouts(); };
        Resize += (_, _) => { if (_layoutReady) ApplyLayouts(); };
    }

    void Capture(Control parent, Dictionary<Control, (Rectangle Bounds, float FontSize)> layout)
    {
        layout.Clear();
        foreach (Control child in parent.Controls) layout[child] = (child.Bounds, child.Font.Size);
    }
    void Apply(Control parent, Dictionary<Control, (Rectangle Bounds, float FontSize)> layout, int baseWidth, int baseHeight)
    {
        if (parent.ClientSize.Width <= 0 || parent.ClientSize.Height <= 0) return;
        float sx = parent.ClientSize.Width / (float)baseWidth, sy = parent.ClientSize.Height / (float)baseHeight;
        float scale = Math.Clamp(Math.Min(sx, sy), 1f, 2.2f);
        foreach (var pair in layout)
        {
            var child = pair.Key; var b = pair.Value.Bounds;
            child.Bounds = new Rectangle((int)Math.Round(b.X * sx), (int)Math.Round(b.Y * sy),
                Math.Max(1, (int)Math.Round(b.Width * sx)), Math.Max(1, (int)Math.Round(b.Height * sy)));
            var size = Math.Clamp(pair.Value.FontSize * scale, 8f, 30f);
            if (Math.Abs(child.Font.Size - size) > .2f)
                child.Font = new Font(child.Font.FontFamily, size, child.Font.Style, GraphicsUnit.Point);
        }
    }
    void CaptureLayouts()
    {
        Capture(_header, _headerLayout); Capture(_footer, _footerLayout);
        Capture(_front, _frontLayout); Capture(_reverse, _reverseLayout); _layoutReady = true;
    }
    void ApplyLayouts()
    {
        Apply(_header, _headerLayout, 920, 82); Apply(_footer, _footerLayout, 920, 66);
        Apply(_front, _frontLayout, 880, 440); Apply(_reverse, _reverseLayout, 880, 440);
    }

    static TextBox Field() => new() { BorderStyle = BorderStyle.FixedSingle, BackColor = PanelInk, ForeColor = White, Font = new Font("Segoe UI", 11), Height = 34 };
    static Button ButtonOf(string text, bool primary) => new() { Text = text, FlatStyle = FlatStyle.Flat, BackColor = primary ? Cyan : PanelInk, ForeColor = primary ? Ground : White, Font = new Font("Segoe UI", 10, FontStyle.Bold), Cursor = Cursors.Hand, Height = 40 };
    void BuildFront()
    {
        _front.Controls.Add(new Label { Text = "The front of your card", Left = 26, Top = 12, AutoSize = true, ForeColor = White, Font = new Font("Segoe UI Semibold", 19) });
        _front.Controls.Add(new Label { Text = "Add the details you want to appear on your personal card.", Left = 26, Top = 42, AutoSize = true, ForeColor = Muted });
        AddField(_front, "FULL NAME", _name, 26, 88, 350); AddField(_front, "AGE", _age, 26, 154, 160); AddField(_front, "HOBBY", _hobby, 26, 220, 350); AddField(_front, "SCHOOL / INSTITUTION", _school, 26, 286, 350); AddField(_front, "ZODIAC SIGN", _zodiac, 26, 352, 220);
        _preview.SetBounds(430, 110, 420, 250); _front.Controls.Add(_preview);
        _front.Controls.Add(new Label { Text = "LIVE CARD PREVIEW", Left = 430, Top = 82, AutoSize = true, ForeColor = Cyan, Font = new Font("Segoe UI", 8, FontStyle.Bold) });
        _front.Controls.Add(new Label { Text = "Your details are saved on this PC. The QR on the back shares the card details with anyone who scans it.", Left = 430, Top = 378, Width = 420, Height = 44, ForeColor = Muted, Font = new Font("Segoe UI", 9) });
    }
    static void AddField(Control parent, string title, Control field, int x, int y, int width)
    {
        parent.Controls.Add(new Label { Text = title, Left = x, Top = y, AutoSize = true, ForeColor = Muted, Font = new Font("Segoe UI", 8, FontStyle.Bold) });
        field.SetBounds(x, y + 24, width, 36); parent.Controls.Add(field);
    }
    void BuildBack()
    {
        _reverse.Controls.Add(new Label { Text = "The back of your card", Left = 26, Top = 12, AutoSize = true, ForeColor = White, Font = new Font("Segoe UI Semibold", 19) });
        _reverse.Controls.Add(new Label { Text = "Draw your signature below. Your QR opens your digital card on the NOTEMETQ website.", Left = 30, Top = 52, AutoSize = true, ForeColor = Muted });
        _reverse.Controls.Add(new Label { Text = "YOUR SIGNATURE", Left = 30, Top = 104, AutoSize = true, ForeColor = Cyan, Font = new Font("Segoe UI", 8, FontStyle.Bold) });
        _signature.SetBounds(26, 116, 370, 148); _reverse.Controls.Add(_signature);
        var clear = ButtonOf("Clear signature", false); clear.SetBounds(26, 278, 138, 34); clear.Click += (_, _) => _signature.ClearSignature(); _reverse.Controls.Add(clear);
        _reverse.Controls.Add(new Label { Text = "SCAN TO VIEW YOUR DIGITAL CARD", Left = 510, Top = 88, AutoSize = true, ForeColor = Cyan, Font = new Font("Segoe UI", 8, FontStyle.Bold) });
        _qr.SetBounds(510, 116, 180, 180); _reverse.Controls.Add(_qr);
        _reverse.Controls.Add(new Label { Text = "NOTEMETQ.ONRENDER.COM", Left = 510, Top = 306, AutoSize = true, ForeColor = Muted, Font = new Font("Segoe UI", 9, FontStyle.Bold) });
        _reverse.Controls.Add(new Label { Text = "The QR contains your card details and signature. Anyone with the QR or link can view them. No card data is uploaded by the app.", Left = 510, Top = 334, Width = 330, Height = 64, ForeColor = Muted, Font = new Font("Segoe UI", 9) });
    }

    bool ValidateFront()
    {
        if (string.IsNullOrWhiteSpace(_name.Text)) { MessageBox.Show(this, "Please enter your name.", "NOTEMETQ card", MessageBoxButtons.OK, MessageBoxIcon.Information); _name.Focus(); return false; }
        if (string.IsNullOrWhiteSpace(_hobby.Text) || string.IsNullOrWhiteSpace(_school.Text)) { MessageBox.Show(this, "Please enter your hobby and school / institution.", "NOTEMETQ card", MessageBoxButtons.OK, MessageBoxIcon.Information); return false; }
        return true;
    }
    void MakeCard()
    {
        _card = new IdentityCard { Name = _name.Text.Trim(), Age = (int)_age.Value, Hobby = _hobby.Text.Trim(), School = _school.Text.Trim(), Zodiac = _zodiac.SelectedItem?.ToString() ?? "" };
        _preview.Card = _card; _preview.Invalidate();
    }
    void ShowPage(int page)
    {
        _page = page; _front.Visible = page == 0; _reverse.Visible = page == 1; _back.Visible = page == 1; _next.Visible = page == 0; _print.Visible = page == 1; _finish.Visible = page == 1;
        _step.Text = page == 0 ? "01 / 02     CARD FRONT" : "02 / 02     SIGNATURE & QR BACK";
        if (page == 1) { _signature.Focus(); RefreshQr(); }
    }
    void RefreshQr()
    {
        if (_card == null) return;
        _card.SignaturePath = _signature.ToSvgPath();
        _shareUrl = CardWizard.ShareUrl(_card);
        try
        {
            using var generator = new QRCodeGenerator(); using var data = generator.CreateQrCode(_shareUrl, QRCodeGenerator.ECCLevel.M);
            using var code = new QRCode(data); var next = code.GetGraphic(6, Color.Black, Color.White, true);
            var old = _qrBitmap; _qrBitmap = next; _qr.Image = _qrBitmap; old?.Dispose(); _finish.Enabled = _card.SignaturePath.Length > 0;
        }
        catch (Exception e) { _finish.Enabled = false; _qr.Image = null; LogCardError(e); }
    }
    static void LogCardError(Exception e) { try { File.AppendAllText(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOTEMETQ", "card-error.log"), DateTime.UtcNow + " " + e + Environment.NewLine); } catch { } }
    void SaveAndFinish()
    {
        if (_card == null || _card.SignaturePath.Length == 0) { MessageBox.Show(this, "Please add your signature before continuing.", "NOTEMETQ card", MessageBoxButtons.OK, MessageBoxIcon.Information); return; }
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(CardWizard.CardFile)!);
            var temp = CardWizard.CardFile + ".tmp"; File.WriteAllText(temp, JsonSerializer.Serialize(_card, new JsonSerializerOptions { WriteIndented = true })); File.Move(temp, CardWizard.CardFile, true);
            _saved = true; DialogResult = DialogResult.OK; Close();
        }
        catch (Exception e) { MessageBox.Show(this, "The card could not be saved: " + e.Message, "NOTEMETQ", MessageBoxButtons.OK, MessageBoxIcon.Error); }
    }
    void PrintCard()
    {
        if (_card == null || _qrBitmap == null) return;
        using var doc = new PrintDocument { DocumentName = "NOTEMETQ Personal Card" }; var page = 0;
        doc.DefaultPageSettings.Landscape = true;
        doc.PrintPage += (_, e) =>
        {
            var b = e.Graphics; if (b == null) return; b.SmoothingMode = SmoothingMode.AntiAlias;
            const int cw = 350, ch = 200; var area = e.MarginBounds; var x = area.Left + (area.Width - cw) / 2; var y = area.Top + (area.Height - ch) / 2;
            using var path = Rounded(new Rectangle(x, y, cw, ch), 16); using var bg = new LinearGradientBrush(new Rectangle(x, y, cw, ch), Color.FromArgb(15, 24, 39), Color.FromArgb(25, 19, 43), 20); b.FillPath(bg, path); using var pen = new Pen(Cyan, 2); b.DrawPath(pen, path);
            using var title = new Font("Segoe UI", 12, FontStyle.Bold); using var small = new Font("Segoe UI", 7); using var body = new Font("Segoe UI", 9); using var white = new SolidBrush(Color.White); using var muted = new SolidBrush(Color.FromArgb(190, 200, 215));
            b.DrawString("NOTEMETQ", title, white, x + 18, y + 14); b.DrawString("NOTQSHO  /  PERSONAL ID", small, new SolidBrush(Cyan), x + 18, y + 38);
            if (page == 0)
            {
                b.DrawString(_card.Name, new Font("Segoe UI Semibold", 17), white, x + 18, y + 66); b.DrawString("AGE  " + _card.Age + "     ZODIAC  " + _card.Zodiac, body, muted, x + 18, y + 105); b.DrawString("HOBBY  " + _card.Hobby, body, muted, x + 18, y + 132); b.DrawString("SCHOOL  " + _card.School, small, muted, x + 18, y + 160);
            }
            else
            {
                using var qr = (Bitmap)_qrBitmap.Clone(); b.DrawImage(qr, x + cw - 104, y + 48, 84, 84); b.DrawString("SIGNATURE", small, muted, x + 18, y + 58); using var sig = _signature.ExportBitmap(); b.DrawImage(sig, x + 18, y + 76, 190, 70); b.DrawString("SCAN TO VIEW DIGITAL CARD", small, white, x + 18, y + 166);
            }
            page++; e.HasMorePages = page < 2;
        };
        using var dialog = new PrintDialog { Document = doc, UseEXDialog = true }; if (dialog.ShowDialog(this) == DialogResult.OK) doc.Print();
    }
    static GraphicsPath Rounded(Rectangle r, int radius) { var p = new GraphicsPath(); int d = radius * 2; p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90); p.CloseFigure(); return p; }
    protected override void OnFormClosing(FormClosingEventArgs e) { if (!_saved && DialogResult != DialogResult.OK) { var ask = MessageBox.Show(this, "Your card is not finished. Close and exit NOTEMETQ?", "Finish your card first", MessageBoxButtons.YesNo, MessageBoxIcon.Question); if (ask == DialogResult.No) { e.Cancel = true; return; } } base.OnFormClosing(e); }
    protected override void Dispose(bool disposing) { if (disposing) { _qrBitmap?.Dispose(); _qr.Image = null; } base.Dispose(disposing); }
}

sealed class SignaturePad : WinPanel
{
    readonly List<List<Point>> _strokes = [];
    bool _drawing;
    public event EventHandler? Changed;
    public SignaturePad() { BackColor = Color.White; Cursor = Cursors.Cross; BorderStyle = BorderStyle.FixedSingle; DoubleBuffered = true; }
    protected override void OnMouseDown(MouseEventArgs e) { if (e.Button == MouseButtons.Left) { _drawing = true; _strokes.Add([e.Location]); Capture = true; Invalidate(); } base.OnMouseDown(e); }
    protected override void OnMouseMove(MouseEventArgs e) { if (_drawing && _strokes.Count > 0) { var s = _strokes[^1]; if (s.Count == 0 || Distance(s[^1], e.Location) >= 2) { s.Add(e.Location); Invalidate(); } } base.OnMouseMove(e); }
    protected override void OnMouseUp(MouseEventArgs e) { if (_drawing) { _drawing = false; Capture = false; Changed?.Invoke(this, EventArgs.Empty); } base.OnMouseUp(e); }
    protected override void OnPaint(PaintEventArgs e) { base.OnPaint(e); e.Graphics.SmoothingMode = SmoothingMode.AntiAlias; using var pen = new Pen(Color.FromArgb(16, 20, 28), 2.5f) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round }; foreach (var s in _strokes) if (s.Count == 1) e.Graphics.FillEllipse(Brushes.Black, s[0].X - 1, s[0].Y - 1, 3, 3); else if (s.Count > 1) e.Graphics.DrawLines(pen, s.ToArray()); if (_strokes.Count == 0) { using var hint = new SolidBrush(Color.FromArgb(130, 140, 155)); e.Graphics.DrawString("Sign here using your mouse or touchpad", new Font("Segoe UI", 10), hint, 12, 12); } }
    public void ClearSignature() { _strokes.Clear(); Invalidate(); Changed?.Invoke(this, EventArgs.Empty); }
    public string ToSvgPath()
    {
        var sb = new StringBuilder(); foreach (var stroke in _strokes)
        {
            if (stroke.Count == 0) continue; var points = stroke.Where((_, i) => i == 0 || i == stroke.Count - 1 || i % Math.Max(1, stroke.Count / 18) == 0).Take(20).ToArray();
            foreach (var (p, i) in points.Select((p, i) => (p, i))) { var x = Math.Clamp((int)Math.Round(p.X * 255d / Math.Max(1, Width)), 0, 255); var y = Math.Clamp((int)Math.Round(p.Y * 90d / Math.Max(1, Height)), 0, 90); sb.Append(i == 0 ? 'M' : 'L').Append(x).Append(',').Append(y); }
            sb.Append(' ');
        }
        return sb.ToString().Trim();
    }
    public Bitmap ExportBitmap() { var b = new Bitmap(Math.Max(1, Width), Math.Max(1, Height)); DrawToBitmap(b, new Rectangle(0, 0, b.Width, b.Height)); return b; }
    static double Distance(Point a, Point b) { var x = a.X - b.X; var y = a.Y - b.Y; return Math.Sqrt(x * x + y * y); }
}

sealed class CardPreview : WinPanel
{
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public IdentityCard? Card { get; set; }
    public CardPreview() { DoubleBuffered = true; BackColor = Color.FromArgb(12, 17, 27); }
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e); var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias;
        g.ScaleTransform(Width / 420f, Height / 250f);
        var r = new Rectangle(8, 8, 404, 234); using var path = new GraphicsPath(); const int radius = 20; path.AddArc(r.X, r.Y, radius, radius, 180, 90); path.AddArc(r.Right - radius, r.Y, radius, radius, 270, 90); path.AddArc(r.Right - radius, r.Bottom - radius, radius, radius, 0, 90); path.AddArc(r.X, r.Bottom - radius, radius, radius, 90, 90); path.CloseFigure(); using var bg = new LinearGradientBrush(r, Color.FromArgb(17, 31, 47), Color.FromArgb(32, 22, 53), 25); g.FillPath(bg, path); using var pen = new Pen(Color.FromArgb(100, 100, 224, 255), 1.4f); g.DrawPath(pen, path);
        using var logo = new SolidBrush(Color.FromArgb(100, 224, 255)); using var title = new Font("Segoe UI", 12, FontStyle.Bold); using var micro = new Font("Segoe UI", 7, FontStyle.Bold); using var main = new Font("Segoe UI Semibold", 18); using var body = new Font("Segoe UI", 9); using var white = new SolidBrush(Color.White); using var muted = new SolidBrush(Color.FromArgb(175, 190, 210));
        g.DrawString("NOTEMETQ", title, white, 24, 22); g.DrawString("NOTQSHO  /  PERSONAL ID", micro, logo, 24, 48); var c = Card; g.DrawString(c?.Name ?? "YOUR NAME", main, white, 24, 92); g.DrawString($"AGE  {c?.Age.ToString() ?? "—"}       ZODIAC  {c?.Zodiac ?? "—"}", body, muted, 24, 132); g.DrawString("HOBBY  " + (c?.Hobby ?? "Your hobby"), body, muted, 24, 160); g.DrawString("SCHOOL  " + (c?.School ?? "Your school"), body, muted, 24, 188); g.DrawString("DEVELOPER  YATHARTH SHRIVASTAVA", micro, muted, 24, 222);
    }
}
