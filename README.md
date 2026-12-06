# Easy PDF — Online PDF Converter & Editor

A complete, 100% browser-based PDF toolkit with a clean multi-tool grid, interactive visual editors, and chained workflows. Runs entirely client-side with zero server uploads required.

## Quick Start (Windows)
Double-click `start.bat` or run:
```powershell
python run_server.py
```
Then open `http://127.0.0.1:8090` in your browser.

## Included 27 Working Tools
- **Organize PDF**: Merge PDF, Split PDF, Remove Pages, Extract Pages, Organize PDF (drag-reorder/rotate/duplicate/delete), Rotate PDF
- **Optimize PDF**: Compress PDF (Extreme / Recommended / Less / Lossless), Repair & Metadata Editor
- **Convert to PDF**: JPG/PNG/WebP to PDF, Word (`.docx`) to PDF, Excel (`.xlsx`/`.csv`) to PDF, PowerPoint (`.pptx`) to PDF, HTML & Markdown to PDF
- **Convert from PDF**: PDF to JPG/PNG, PDF to Word (`.docx`), PDF to Excel (`.xlsx`/`.csv`), PDF to PowerPoint (`.pptx`), PDF to Text/Markdown
- **Edit & Sign PDF**: Sign PDF (Draw / Type / Upload), Watermark (Text or Image, Tiled or Positioned), Page Numbers, Edit & Annotate PDF (Text / Highlight / Box / Freehand), Crop PDF
- **PDF Security & OCR**: Protect PDF (RC4 128-bit encryption + permissions), Unlock PDF, Redact PDF (permanent pixel-level blackouts), OCR PDF (Tesseract.js Searchable PDF / Text)

## Customize Your Own Brand
- **Brand Name & Language**: Edit `js/config.js` (`brandPrefix`, `brandHighlight`, `brandSuffix`, `defaultLanguage`).
- **Colors & Theme**: Edit `css/theme.css` (`--brand-red`, category colors, light/dark surface variables).
