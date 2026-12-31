import 'dart:convert';
import 'dart:typed_data';
import 'browser_helper.dart';

String _escHtml(Object? v) {
  final s = (v ?? '').toString();
  return s
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
}

/// Downloads an Excel workbook (.xls) containing each Event's Name, Code, Venue, Status,
/// Check-In URL, and scannable QR Code image right beside its Event Name.
void exportEventQrsExcel(
  List<Map<String, dynamic>> events, {
  String filename = 'vims-event-qrs.xls',
}) {
  final origin = detectWebOrigin();
  final rows = StringBuffer();
  for (final e in events) {
    final name = (e['name'] ?? '').toString();
    final status = (e['status'] ?? '').toString();
    final venue = (e['venue'] ?? '').toString();
    final slug = (e['slug'] ?? e['id'] ?? '').toString();
    final checkinUrl = '$origin/?portal=attendee&event=${Uri.encodeComponent(slug)}';
    final qrImgUrl =
        'https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${Uri.encodeComponent(checkinUrl)}';

    rows.writeln('''
      <tr style="height:125px;vertical-align:middle;">
        <td style="font-weight:bold;padding:8px;border:1px solid #CBD5E1;">${_escHtml(name)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;">${_escHtml(status)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;">${_escHtml(venue)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;font-family:monospace;">${_escHtml(slug)}</td>
        <td style="padding:8px;border:1px solid #CBD5E1;"><a href="${_escHtml(checkinUrl)}">${_escHtml(checkinUrl)}</a></td>
        <td style="padding:8px;border:1px solid #CBD5E1;text-align:center;">
          <img src="${_escHtml(qrImgUrl)}" width="110" height="110" alt="QR ${_escHtml(name)}" />
        </td>
      </tr>
    ''');
  }

  final html = '''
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

  final bytes = Uint8List.fromList(utf8.encode('\uFEFF$html'));
  downloadBytesInBrowser(bytes, filename, 'application/vnd.ms-excel;charset=utf-8');
}

/// Downloads a styled Excel workbook (.xls) for filtered attendees / members / connections
/// (filtered by Event, Domain/Industry, and/or Department/Role).
void exportFilteredPeopleExcel(
  List<Map<String, dynamic>> people, {
  required String filename,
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
        <td style="font-weight:bold;padding:7px;border:1px solid #CBD5E1;">${_escHtml(fullName)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(company)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(role)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(domain)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(email)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;mso-number-format:'\\@';">${_escHtml(phone)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(city)}</td>
        <td style="padding:7px;border:1px solid #CBD5E1;">${_escHtml(eventName)}</td>
      </tr>
    ''');
  }

  final html = '''
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:x="urn:schemas-microsoft-com:office:excel"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8" />
  <title>${_escHtml(sheetTitle)}</title>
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

  final bytes = Uint8List.fromList(utf8.encode('\uFEFF$html'));
  downloadBytesInBrowser(bytes, filename, 'application/vnd.ms-excel;charset=utf-8');
}
