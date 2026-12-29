export interface PhoneContactEntry {
  name: string;
  company?: string;
  phone?: string;
}

function escapeVcf(val: string): string {
  return val
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, " ")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .trim();
}

/**
 * Formats contact display name as `Name (Company)` — e.g. `Deepa M (Some More Foods Pvt. Ltd.)`.
 * Avoids repeating `Company (Company)` on company-only visiting cards.
 */
export function formatPhoneContactName(name?: string, company?: string): string {
  const n = (name ?? "").trim();
  const c = (company ?? "").trim();
  if (n && c && n.toLowerCase() !== c.toLowerCase() && !n.toLowerCase().includes(`(${c.toLowerCase()})`)) {
    return `${n} (${c})`;
  }
  return n || c || "Contact";
}

/**
 * Builds a standards-compliant multi-contact vCard 3.0 bundle:
 * Display Name = `Name (Company)` + Contact Number (`TEL`), clean & compatible with iPhone & Android Contacts.
 */
export function buildMultiContactVcf(entries: PhoneContactEntry[]): string {
  return entries
    .map((c) => {
      const displayName = formatPhoneContactName(c.name, c.company);
      const safeName = escapeVcf(displayName);
      const rawPhones = (c.phone ?? "")
        .split(/[\/,;]+/)
        .map((p) => p.replace(/[^\d+\-() ]/g, "").trim())
        .filter((p) => p.replace(/\D/g, "").length >= 6);
      const uniquePhones = Array.from(new Set(rawPhones));

      return [
        "BEGIN:VCARD",
        "VERSION:3.0",
        `N:;${safeName};;;`,
        `FN:${safeName}`,
        ...uniquePhones.map((num) => `TEL;TYPE=CELL,VOICE:${num}`),
        "END:VCARD",
      ]
        .filter(Boolean)
        .join("\r\n");
    })
    .join("\r\n");
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isAndroidDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android/i.test(navigator.userAgent || "");
}

/**
 * Saves 1 or ALL contacts (up to 50+) to the phone in ONE tap on BOTH iPhone & Android:
 * - iPhone/iPad Safari: POSTs to `/api/v1/vcard-bundle` (`mode=inline`) -> opens native iOS "Add All N Contacts" sheet.
 * - Android Chrome / Samsung Internet: POSTs to `/api/v1/vcard-bundle` (`mode=attachment`) -> genuine HTTP `.vcf`
 *   download (never broken `blob:` `.txt`) -> tap Open to import all N contacts into Google/Phone Contacts!
 * - Desktop: triggers immediate `.vcf` file download.
 */
export function saveContactsToPhone(entries: PhoneContactEntry[], filename = "vims-all-contacts.vcf"): number {
  const valid = entries.filter((c) => (c.name || c.company || c.phone || "").trim().length > 0);
  if (valid.length === 0) return 0;

  const vcf = buildMultiContactVcf(valid);
  const ios = isIosDevice();
  const android = isAndroidDevice();

  if (ios || android) {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/api/v1/vcard-bundle";
    form.style.display = "none";

    const vcfField = document.createElement("input");
    vcfField.type = "hidden";
    vcfField.name = "vcf";
    vcfField.value = vcf;
    form.appendChild(vcfField);

    const nameField = document.createElement("input");
    nameField.type = "hidden";
    nameField.name = "filename";
    nameField.value = filename;
    form.appendChild(nameField);

    const modeField = document.createElement("input");
    modeField.type = "hidden";
    modeField.name = "mode";
    modeField.value = ios ? "inline" : "attachment";
    form.appendChild(modeField);

    document.body.appendChild(form);
    form.submit();
    setTimeout(() => {
      try {
        document.body.removeChild(form);
      } catch {
        // ignore
      }
    }, 1500);
    return valid.length;
  }

  const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return valid.length;
}
