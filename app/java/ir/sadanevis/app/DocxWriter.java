// صدانویس — GPL-3.0-or-later. Minimal Word (.docx, OOXML) writer for right-to-left Persian documents.
// Pure Java (no Android APIs) so it can be tested on a desktop JVM. Paragraphs carry w:bidi, runs w:rtl + w:cs font,
// and Vazirmatn (Regular + Bold) is embedded as obfuscated fonts (ECMA-376 17.8.1) so the document looks the same on
// computers that don't have the font.
package ir.sadanevis.app;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

final class DocxWriter {
    static final String FONT = "Vazirmatn";

    String title = "", meta = "";
    List<String> summary;            // original sentences (null = no summary section)
    String summaryTitle = "چکیده";
    byte[] diagramPng;               // null = no diagram
    String diagramTitle = "نمودار ذهنی";
    String textTitle = "متن کامل";
    String text = "";
    byte[] fontRegular, fontBold;    // TTF bytes; null = declare the font only

    private final StringBuilder body = new StringBuilder();

    static String esc(String s) {
        StringBuilder b = new StringBuilder(s.length() + 16);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '&': b.append("&amp;"); break;
                case '<': b.append("&lt;"); break;
                case '>': b.append("&gt;"); break;
                case '"': b.append("&quot;"); break;
                default:
                    if (c < 0x20 && c != '\t') continue;          // invalid in XML 1.0
                    if (c == '\uFFFE' || c == '\uFFFF') continue;
                    b.append(c);
            }
        }
        return b.toString();
    }

    private static String rPr(boolean bold, int halfPts, String color) {
        return "<w:rPr><w:rFonts w:ascii=\"" + FONT + "\" w:hAnsi=\"" + FONT + "\" w:cs=\"" + FONT + "\" w:eastAsia=\"" + FONT + "\"/>"
                + (bold ? "<w:b/><w:bCs/>" : "") + (color != null ? "<w:color w:val=\"" + color + "\"/>" : "")
                + "<w:sz w:val=\"" + halfPts + "\"/><w:szCs w:val=\"" + halfPts + "\"/><w:rtl/><w:lang w:val=\"fa-IR\" w:bidi=\"fa-IR\"/></w:rPr>";
    }

    /** One RTL paragraph; "\n" inside becomes a line break. jc: both | center */
    private void para(String text, boolean bold, int halfPts, String color, String jc, int spaceAfter, String style) {
        body.append("<w:p><w:pPr>");
        if (style != null) body.append("<w:pStyle w:val=\"").append(style).append("\"/>");
        body.append("<w:bidi/><w:spacing w:after=\"").append(spaceAfter).append("\" w:line=\"360\" w:lineRule=\"auto\"/>")
            .append("<w:jc w:val=\"").append(jc).append("\"/>").append(rPr(bold, halfPts, color)).append("</w:pPr>");
        String[] lines = text.split("\n", -1);
        for (int i = 0; i < lines.length; i++) {
            body.append("<w:r>").append(rPr(bold, halfPts, color));
            if (i > 0) body.append("<w:br/>");
            body.append("<w:t xml:space=\"preserve\">").append(esc(lines[i])).append("</w:t></w:r>");
        }
        body.append("</w:p>");
    }

    private static int[] pngSize(byte[] p) {
        if (p == null || p.length < 24 || p[1] != 'P' || p[2] != 'N' || p[3] != 'G') return null;
        int w = ((p[16] & 255) << 24) | ((p[17] & 255) << 16) | ((p[18] & 255) << 8) | (p[19] & 255);
        int h = ((p[20] & 255) << 24) | ((p[21] & 255) << 16) | ((p[22] & 255) << 8) | (p[23] & 255);
        return new int[]{w, h};
    }

    private void image(int[] wh) {
        long maxW = (long) (6.3 * 914400), maxH = (long) (8.6 * 914400);
        long cx = maxW, cy = cx * wh[1] / Math.max(1, wh[0]);
        if (cy > maxH) { cy = maxH; cx = cy * wh[0] / Math.max(1, wh[1]); }
        body.append("<w:p><w:pPr><w:bidi/><w:jc w:val=\"center\"/></w:pPr><w:r><w:drawing>")
            .append("<wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"").append(cx).append("\" cy=\"").append(cy).append("\"/>")
            .append("<wp:docPr id=\"1\" name=\"mindmap\"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>")
            .append("<a:graphic><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic>")
            .append("<pic:nvPicPr><pic:cNvPr id=\"1\" name=\"mindmap.png\"/><pic:cNvPicPr/></pic:nvPicPr>")
            .append("<pic:blipFill><a:blip r:embed=\"rIdImg1\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>")
            .append("<pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"").append(cx).append("\" cy=\"").append(cy).append("\"/></a:xfrm>")
            .append("<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>");
    }

    private void heading(String t) {
        para(t, true, 30, "2F4B66", "both", 120, "Heading1");
    }

    void write(OutputStream out) throws IOException {
        body.setLength(0);
        para(title, true, 40, "1D1A2E", "center", 80, "Title");
        if (meta != null && !meta.isEmpty()) para(meta, false, 20, "6C6787", "center", 240, null);
        if (summary != null && !summary.isEmpty()) {
            heading(summaryTitle);
            for (String s : summary) para("• " + s, false, 24, null, "both", 100, null);
        }
        int[] wh = pngSize(diagramPng);
        if (wh != null) { heading(diagramTitle); image(wh); }
        heading(textTitle);
        for (String p : text.replace("\r", "").split("\n[ \t]*\n+")) {
            if (p.trim().isEmpty()) continue;
            para(p.trim(), false, 24, null, "both", 160, null);
        }

        String keyR = fontRegular != null ? "{" + UUID.randomUUID().toString().toUpperCase() + "}" : null;
        String keyB = fontBold != null ? "{" + UUID.randomUUID().toString().toUpperCase() + "}" : null;

        ZipOutputStream z = new ZipOutputStream(out, StandardCharsets.UTF_8);
        put(z, "[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
                + "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
                + "<Default Extension=\"xml\" ContentType=\"application/xml\"/>"
                + "<Default Extension=\"png\" ContentType=\"image/png\"/>"
                + "<Default Extension=\"odttf\" ContentType=\"application/vnd.openxmlformats-officedocument.obfuscatedFont\"/>"
                + "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>"
                + "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>"
                + "<Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>"
                + "<Override PartName=\"/word/fontTable.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml\"/>"
                + "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>"
                + "<Override PartName=\"/docProps/app.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.extended-properties+xml\"/>"
                + "</Types>");
        put(z, "_rels/.rels", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
                + "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>"
                + "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties\" Target=\"docProps/core.xml\"/>"
                + "<Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties\" Target=\"docProps/app.xml\"/>"
                + "</Relationships>");
        String now = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US) {{ setTimeZone(java.util.TimeZone.getTimeZone("UTC")); }}.format(new java.util.Date());
        put(z, "docProps/core.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<cp:coreProperties xmlns:cp=\"http://schemas.openxmlformats.org/package/2006/metadata/core-properties\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\""
                + " xmlns:dcterms=\"http://purl.org/dc/terms/\" xmlns:xsi=\"http://www.w3.org/2001/XMLSchema-instance\">"
                + "<dc:title>" + esc(title) + "</dc:title><dc:creator>صدانویس</dc:creator><dc:language>fa-IR</dc:language>"
                + "<dcterms:created xsi:type=\"dcterms:W3CDTF\">" + now + "</dcterms:created></cp:coreProperties>");
        put(z, "docProps/app.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<Properties xmlns=\"http://schemas.openxmlformats.org/officeDocument/2006/extended-properties\"><Application>Sadanevis</Application></Properties>");
        String docRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
                + "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/>"
                + "<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>"
                + "<Relationship Id=\"rId3\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable\" Target=\"fontTable.xml\"/>"
                + (wh != null ? "<Relationship Id=\"rIdImg1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/mindmap.png\"/>" : "")
                + "</Relationships>";
        put(z, "word/_rels/document.xml.rels", docRels);
        String rf = "<w:rFonts w:ascii=\"" + FONT + "\" w:hAnsi=\"" + FONT + "\" w:cs=\"" + FONT + "\" w:eastAsia=\"" + FONT + "\"/>";
        put(z, "word/styles.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
                + "<w:docDefaults><w:rPrDefault><w:rPr>" + rf + "<w:sz w:val=\"24\"/><w:szCs w:val=\"24\"/><w:rtl/><w:lang w:val=\"fa-IR\" w:eastAsia=\"en-US\" w:bidi=\"fa-IR\"/></w:rPr></w:rPrDefault>"
                + "<w:pPrDefault><w:pPr><w:bidi/><w:spacing w:after=\"160\" w:line=\"360\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>"
                + "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:pPr><w:bidi/></w:pPr><w:rPr>" + rf + "<w:rtl/></w:rPr></w:style>"
                + "<w:style w:type=\"paragraph\" w:styleId=\"Title\"><w:name w:val=\"Title\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/>"
                + "<w:pPr><w:bidi/><w:jc w:val=\"center\"/></w:pPr><w:rPr>" + rf + "<w:b/><w:bCs/><w:sz w:val=\"40\"/><w:szCs w:val=\"40\"/></w:rPr></w:style>"
                + "<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/>"
                + "<w:pPr><w:keepNext/><w:bidi/><w:spacing w:before=\"360\" w:after=\"120\"/><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr>" + rf + "<w:b/><w:bCs/><w:color w:val=\"2F4B66\"/><w:sz w:val=\"30\"/><w:szCs w:val=\"30\"/></w:rPr></w:style>"
                + "</w:styles>");
        put(z, "word/settings.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<w:settings xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">"
                + (keyR != null ? "<w:embedTrueTypeFonts/><w:saveSubsetFonts/>" : "")
                + "<w:defaultTabStop w:val=\"720\"/><w:characterSpacingControl w:val=\"doNotCompress\"/>"
                + "<w:themeFontLang w:val=\"en-US\" w:bidi=\"fa-IR\"/><w:compat><w:compatSetting w:name=\"compatibilityMode\" w:uri=\"http://schemas.microsoft.com/office/word\" w:val=\"15\"/></w:compat>"
                + "</w:settings>");
        StringBuilder ft = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<w:fonts xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">"
                + "<w:font w:name=\"" + FONT + "\"><w:charset w:val=\"B2\"/><w:family w:val=\"swiss\"/><w:pitch w:val=\"variable\"/>");
        StringBuilder ftRels = new StringBuilder("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
        if (keyR != null) {
            ft.append("<w:embedRegular r:id=\"rIdF1\" w:fontKey=\"").append(keyR).append("\"/>");
            ftRels.append("<Relationship Id=\"rIdF1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/font\" Target=\"fonts/font1.odttf\"/>");
        }
        if (keyB != null) {
            ft.append("<w:embedBold r:id=\"rIdF2\" w:fontKey=\"").append(keyB).append("\"/>");
            ftRels.append("<Relationship Id=\"rIdF2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/font\" Target=\"fonts/font2.odttf\"/>");
        }
        ft.append("</w:font></w:fonts>");
        ftRels.append("</Relationships>");
        put(z, "word/fontTable.xml", ft.toString());
        if (keyR != null || keyB != null) put(z, "word/_rels/fontTable.xml.rels", ftRels.toString());
        if (keyR != null) put(z, "word/fonts/font1.odttf", obfuscate(fontRegular, keyR));
        if (keyB != null) put(z, "word/fonts/font2.odttf", obfuscate(fontBold, keyB));
        if (wh != null) put(z, "word/media/mindmap.png", diagramPng);
        put(z, "word/document.xml", "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
                + "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\""
                + " xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\""
                + " xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\""
                + " xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\""
                + " xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><w:body>"
                + body
                + "<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1300\" w:right=\"1300\" w:bottom=\"1300\" w:left=\"1300\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/>"
                + "<w:bidi/></w:sectPr></w:body></w:document>");
        z.finish();
    }

    /** ECMA-376 Part 1, 17.8.1: XOR the first 32 bytes with the font key GUID (bytes in reverse order). */
    static byte[] obfuscate(byte[] font, String guid) {
        String hex = guid.replace("{", "").replace("}", "").replace("-", "");
        byte[] key = new byte[16];
        for (int i = 0; i < 16; i++) key[i] = (byte) Integer.parseInt(hex.substring(30 - 2 * i, 32 - 2 * i), 16);
        byte[] out = font.clone();
        for (int i = 0; i < 32 && i < out.length; i++) out[i] ^= key[i % 16];
        return out;
    }

    private static void put(ZipOutputStream z, String name, String s) throws IOException { put(z, name, s.getBytes(StandardCharsets.UTF_8)); }
    private static void put(ZipOutputStream z, String name, byte[] b) throws IOException {
        z.putNextEntry(new ZipEntry(name)); z.write(b); z.closeEntry();
    }

    byte[] toBytes() throws IOException { ByteArrayOutputStream bo = new ByteArrayOutputStream(); write(bo); return bo.toByteArray(); }
}
