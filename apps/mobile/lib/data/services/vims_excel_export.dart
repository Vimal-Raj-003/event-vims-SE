import 'dart:convert';
import 'dart:typed_data';
import 'package:qr_flutter/qr_flutter.dart';
import 'browser_helper.dart';

/// M-05: Generates a self-contained SVG QR data URI locally in Dart (zero third-party
/// network calls to external QR servers like api.qrserver.com).
String buildLocalQrSvgDataUri(String data, {int size = 150}) {
  final qrCode = QrCode.fromData(
    data: data,
    errorCorrectLevel: QrErrorCorrectLevel.M,
  );
  final qrImage = QrImage(qrCode);
  final count = qrImage.moduleCount;
  const quiet = 2;
  final total = count + quiet * 2;
  final rects = StringBuffer();
  for (var y = 0; y < count; y++) {
    for (var x = 0; x < count; x++) {
      if (qrImage.isDark(y, x)) {
        rects.write('<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>');
      }
    }
  }
  final svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="$size" height="$size" viewBox="0 0 $total $total" shape-rendering="crispEdges">'
      '<rect width="100%" height="100%" fill="#FFFFFF"/>'
      '<g fill="#0A1628">${rects.toString()}</g>'
      '</svg>';
  return 'data:image/svg+xml;base64,${base64Encode(utf8.encode(svg))}';
}

/// M-02: Neutralises spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`,
/// or whitespace-padded formula starters) by prefixing a leading single quote (`'`),
/// while preserving empty strings, normal text, and a standalone `"-"` placeholder.
String sanitizeExcelCell(Object? v) {
  final s = (v ?? '').toString();
  if (s.isEmpty || s == '-') return s;

  final first = s.codeUnitAt(0);
  final startsDangerous = first == 0x3D /* = */ ||
      first == 0x2B /* + */ ||
      first == 0x2D /* - */ ||
      first == 0x40 /* @ */ ||
      first == 0x09 /* \t */ ||
      first == 0x0D /* \r */;

  var trimmedDangerous = false;
  if (!startsDangerous) {
    final trimmed = s.trimLeft();
    if (trimmed.isNotEmpty && trimmed != '-') {
      final tf = trimmed.codeUnitAt(0);
      trimmedDangerous = tf == 0x3D || tf == 0x2B || tf == 0x2D || tf == 0x40;
    }
  }

  return (startsDangerous || trimmedDangerous) ? "'$s" : s;
}

String _escHtml(Object? v) {
  final s = (v ?? '').toString();
  return s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
}

String _escExcelCell(Object? v) => _escHtml(sanitizeExcelCell(v));

/// Builds the HTML-based Excel (.xls) document for event QR codes with formula-injection protection.
String buildEventQrsExcelHtml(
  List<Map<String, dynamic>> events, {
  required String origin,
}) {
  final rows = StringBuffer();
  for (final e in events) {
    final name = (e['name'] ?? '').toString();
    final status = (e['status'] ?? '').toString();
    final venue = (e['venue'] ?? '').toString();
    final slug = (e['slug'] ?? e['id'] ?? '').toString();
    final checkinUrl = '$origin/?portal=attendee&event=${Uri.encodeComponent(slug)}';
    final qrImgUrl = buildLocalQrSvgDataUri(checkinUrl, size: 150);

    rows.writeln('''
      <tr style="height:125px;vertical-align:middle;">
        <td style="font-weight:bold;padding:8px;border:1px solid #CBD5E1;">${_escExcelCell(name)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;">${_escExcelCell(status)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;">${_escExcelCell(venue)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;font-family:monospace;">${_escExcelCell(slug)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;"><a href="${_escHtml(checkinUrl)}">${_escExcelCell(checkinUrl)}</a></td>
        <td style="padding:8px;border:1px solid #CBD5E1;text-align:center;">
          <img src="${_escHtml(qrImgUrl)}" width="110" height="110" alt="QR ${_escHtml(name)}" />
        </td>
      </tr>
    ''');
  }

  return '''
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; }
    table { border-collapse: collapse; width: 100%; }
    th { background: #0E1F3D; color: #F2EBDA; font-weight: bold; padding: 10px 8px; border: 1px solid #0E1F3D; text-align: left; }
  </style>
</head>
<body>
  <table>
    <thead>
      <tr>
        <th>Event Name</th>
        <th>Status</th>
        <th>Venue</th>
        <th>Event Code</th>
        <th>Event QR Check-In Link</th>
        <th>Event QR Code</th>
      </tr>
    </thead>
    <tbody>
      ${rows.toString()}
    </tbody>
  </table>
</body>
</html>
''';
}

/// Downloads an Excel workbook (.xls) containing each Event's Name, Code, Venue, Status,
/// Check-In URL, and scannable QR Code image right beside its Event Name.
void exportEventQrsExcel(
  List<Map<String, dynamic>> events, {
  String filename = 'vims-event-qrs.xls',
}) {
  final html = buildEventQrsExcelHtml(events, origin: detectWebOrigin());
  final bytes = Uint8List.fromList(utf8.encode('\uFEFF$html'));
  downloadBytesInBrowser(bytes, filename, 'application/vnd.ms-excel;charset=utf-8');
}

/// Builds the HTML-based Excel (.xls) document for filtered people with formula-injection protection.
String buildFilteredPeopleExcelHtml(
  List<Map<String, dynamic>> people, {
  String sheetTitle = 'VIMS Attendees',
}) {
  final rows = StringBuffer();
  for (final p in people) {
    final fullName = (p['fullName'] ??
            '${p['firstName'] ?? ''} ${p['lastName'] ?? ''}'.trim())
        .toString();
    final company = (p['company'] ?? '').toString();
    final role = (p['designation'] ?? p['role'] ?? '').toString();
    final domain = (p['industry'] ?? '').toString();
    final email = (p['email'] ?? '').toString();
    final phone = (p['phone'] ?? '').toString();
    final city = (p['city'] ?? '').toString();
    final eventName = (p['eventName'] ?? '').toString();

    rows.writeln('''
      <tr>
        <td style="font-weight:bold;padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(fullName)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(company)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(role)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(domain)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(email)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;mso-number-format:'\\@';">${_escExcelCell(phone)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(city)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escExcelCell(eventName)}</td>
      </tr>
    ''');
  }

  return '''
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8" />
  <title>${_escExcelCell(sheetTitle)}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 12px; }
    table { border-collapse: collapse; width: 100%; }
    th { background: #0E1F3D; color: #F2EBDA; font-weight: bold; padding: 9px 7px; border: 1px solid #0E1F3D; text-align: left; }
  </style>
</head>
<body>
  <table>
    <thead>
      <tr>
        <th>Name</th>
        <th>Company</th>
        <th>Department / Role</th>
        <th>Domain / Industry</th>
        <th>Email</th>
        <th>Phone</th>
        <th>City</th>
        <th>Event</th>
      </tr>
    </thead>
    <tbody>
      ${rows.toString()}
    </tbody>
  </table>
</body>
</html>
''';
}

/// Downloads a styled Excel workbook (.xls) for filtered attendees / members / connections
/// (filtered by Event, Domain/Industry, and/or Department/Role).
void exportFilteredPeopleExcel(
  List<Map<String, dynamic>> people, {
  required String filename,
  String sheetTitle = 'VIMS Attendees',
}) {
  final html = buildFilteredPeopleExcelHtml(people, sheetTitle: sheetTitle);
  final bytes = Uint8List.fromList(utf8.encode('\uFEFF$html'));
  downloadBytesInBrowser(bytes, filename, 'application/vnd.ms-excel;charset=utf-8');
}
