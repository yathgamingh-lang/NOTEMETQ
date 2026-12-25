using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace NOTEMETQ.Spatial;

/// <summary>A lightweight full-monitor selection surface for Circle to Search.</summary>
public sealed class CircleSelectionWindow : Form
{
    Point _start, _end;
    bool _dragging;
    public Rectangle? Selection { get; private set; }

    public CircleSelectionWindow()
    {
        var monitor = Screen.FromPoint(Cursor.Position).Bounds;
        Bounds = monitor;
        StartPosition = FormStartPosition.Manual;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        KeyPreview = true;
        DoubleBuffered = true;
        BackColor = Color.Magenta;
        TransparencyKey = Color.Magenta;
        Cursor = Cursors.Cross;
    }

    protected override void OnShown(EventArgs e) { base.OnShown(e); Activate(); Focus(); }

    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using var shade = new SolidBrush(Color.FromArgb(76, 7, 10, 18));
        e.Graphics.FillRectangle(shade, ClientRectangle);
        using var labelBg = new SolidBrush(Color.FromArgb(225, 12, 17, 28));
        using var labelPath = Rounded(new Rectangle(22, 22, 360, 48), 12);
        e.Graphics.FillPath(labelBg, labelPath);
        using var label = new SolidBrush(Color.FromArgb(245, 245, 249));
        using var font = new Font("Segoe UI", 11, FontStyle.Bold);
        e.Graphics.DrawString("CIRCLE TO SEARCH  ·  Drag around an area  ·  Esc to cancel", font, label, 36, 36);
        if (!_dragging && Selection == null) return;
        var r = Rect(_start, _end);
        if (r.Width < 1 || r.Height < 1) return;
        using var fill = new SolidBrush(Color.FromArgb(38, 104, 232, 255));
        using var pen = new Pen(Color.FromArgb(245, 104, 232, 255), 2.5f);
        e.Graphics.FillRectangle(fill, r);
        e.Graphics.DrawRectangle(pen, r);
    }

    protected override void OnMouseDown(MouseEventArgs e)
    {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        _start = _end = e.Location; _dragging = true; Capture = true; Invalidate();
    }

    protected override void OnMouseMove(MouseEventArgs e)
    {
        base.OnMouseMove(e);
        if (!_dragging) return;
        _end = e.Location; Invalidate();
    }

    protected override void OnMouseUp(MouseEventArgs e)
    {
        base.OnMouseUp(e);
        if (!_dragging || e.Button != MouseButtons.Left) return;
        _end = e.Location; _dragging = false; Capture = false;
        var r = Rect(_start, _end);
        if (r.Width < 12 || r.Height < 12) { Invalidate(); return; }
        Selection = new Rectangle(Bounds.Left + r.Left, Bounds.Top + r.Top, r.Width, r.Height);
        DialogResult = DialogResult.OK; Close();
    }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.KeyCode == Keys.Escape) { DialogResult = DialogResult.Cancel; Close(); e.Handled = true; return; }
        base.OnKeyDown(e);
    }

    static GraphicsPath Rounded(Rectangle r, int radius)
    {
        var d = radius * 2; var p = new GraphicsPath();
        p.AddArc(r.Left, r.Top, d, d, 180, 90);
        p.AddArc(r.Right - d, r.Top, d, d, 270, 90);
        p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        p.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure(); return p;
    }
    static Rectangle Rect(Point a, Point b) => Rectangle.FromLTRB(Math.Min(a.X,b.X), Math.Min(a.Y,b.Y), Math.Max(a.X,b.X), Math.Max(a.Y,b.Y));
}
