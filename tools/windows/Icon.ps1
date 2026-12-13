param([string]$OutputFile)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(256, 256)
$surface = [Drawing.Graphics]::FromImage($bitmap)
$surface.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
$outline = [Drawing.Drawing2D.GraphicsPath]::new()
$outline.AddArc(4,4,112,112,180,90)
$outline.AddArc(140,4,112,112,270,90)
$outline.AddArc(140,140,112,112,0,90)
$outline.AddArc(4,140,112,112,90,90)
$outline.CloseFigure()
$navy = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(24,27,49))
$coral = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(255,92,85))
$surface.FillPath($navy,$outline)
$surface.FillEllipse($coral,81,81,94,94)
$pen = [Drawing.Pen]::new([Drawing.Color]::White,15)
$pen.StartCap = $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
for ($i=0; $i -lt 4; $i++) {
    $surface.DrawLine($pen,54,94,54,73)
    $surface.DrawArc($pen,54,54,38,38,180,90)
    $surface.DrawLine($pen,73,54,94,54)
    $surface.TranslateTransform(256,0)
    $surface.RotateTransform(90)
}
$stream = [IO.MemoryStream]::new()
$bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
$writer = [IO.BinaryWriter]::new([IO.File]::Create($OutputFile))
try {
    $writer.Write([byte[]](0,0,1,0,1,0,0,0,0,0,1,0,32,0))
    $writer.Write([int]$stream.Length)
    $writer.Write([int]22)
    $writer.Write($stream.ToArray())
} finally {
    foreach ($item in @($writer,$stream,$surface,$bitmap,$outline,$pen,$navy,$coral)) { $item.Dispose() }
}
