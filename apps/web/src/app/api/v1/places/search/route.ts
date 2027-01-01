import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

interface PlaceResult {
  id: string;
  name: string;
  address: string;
  lat: string | null;
  lon: string | null;
  mapsUrl: string;
  embedQuery: string;
  source: "google" | "arcgis" | "photon" | "direct";
}

async function fetchJsonWithTimeout(url: string, init: RequestInit = {}, ms = 4000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { ...init, cache: "no-store", signal: ctrl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function searchGooglePlaces(q: string, apiKey: string): Promise<PlaceResult[]> {
  const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;
  const data = (await fetchJsonWithTimeout(url)) as {
    predictions?: Array<{
      place_id: string;
      description: string;
      structured_formatting?: { main_text?: string; secondary_text?: string };
    }>;
  } | null;

  if (!data?.predictions?.length) return [];
  return data.predictions.slice(0, 8).map((p) => {
    const name = p.structured_formatting?.main_text || p.description.split(",")[0] || q;
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.description)}&query_place_id=${encodeURIComponent(p.place_id)}`;
    return {
      id: `g_${p.place_id}`,
      name,
      address: p.description,
      lat: null,
      lon: null,
      mapsUrl,
      embedQuery: p.description,
      source: "google",
    };
  });
}

async function searchArcGis(q: string): Promise<PlaceResult[]> {
  // ArcGIS World Geocoder returns every street, corner, block, village, shop & POI globally
  const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/suggest?f=json&maxSuggestions=8&text=${encodeURIComponent(q)}`;
  const data = (await fetchJsonWithTimeout(url)) as {
    suggestions?: Array<{ text: string; magicKey: string; isCollection?: boolean }>;
  } | null;

  if (!data?.suggestions?.length) return [];
  return data.suggestions.map((s, idx) => {
    const parts = s.text.split(",").map((x) => x.trim());
    const name = parts[0] || q;
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.text)}`;
    return {
      id: `arc_${idx}_${s.magicKey.slice(0, 14)}`,
      name,
      address: s.text,
      lat: null,
      lon: null,
      mapsUrl,
      embedQuery: s.text,
      source: "arcgis",
    };
  });
}

async function searchPhoton(q: string): Promise<PlaceResult[]> {
  const url = `https://photon.komoot.io/api/?limit=6&q=${encodeURIComponent(q)}`;
  const data = (await fetchJsonWithTimeout(url, {
    headers: { "User-Agent": "VIMSEvents/1.0" },
  })) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        osm_id?: number;
        name?: string;
        street?: string;
        housenumber?: string;
        locality?: string;
        district?: string;
        city?: string;
        county?: string;
        state?: string;
        postcode?: string;
        country?: string;
      };
    }>;
  } | null;

  if (!data?.features?.length) return [];
  return data.features.map((f, idx) => {
    const p = f.properties ?? {};
    const lon = f.geometry?.coordinates?.[0];
    const lat = f.geometry?.coordinates?.[1];
    const streetLine = [p.housenumber, p.street].filter(Boolean).join(" ").trim();
    const name = p.name || streetLine || p.locality || p.city || q;
    const addressParts = [
      p.name,
      streetLine && streetLine !== p.name ? streetLine : null,
      p.locality,
      p.district,
      p.city || p.county,
      p.state,
      p.postcode,
      p.country,
    ].filter((v): v is string => Boolean(v && v.trim()));
    const address = Array.from(new Set(addressParts)).join(", ") || name;
    const latStr = typeof lat === "number" ? lat.toFixed(6) : null;
    const lonStr = typeof lon === "number" ? lon.toFixed(6) : null;
    const mapsUrl =
      latStr && lonStr
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latStr},${lonStr}`)}`
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

    return {
      id: `ph_${p.osm_id ?? idx}`,
      name,
      address,
      lat: latStr,
      lon: lonStr,
      mapsUrl,
      embedQuery: latStr && lonStr ? `${latStr},${lonStr}` : address,
      source: "photon",
    };
  });
}

async function reverseGeocode(lat: string, lon: string): Promise<PlaceResult> {
  const arcUrl = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?f=json&location=${encodeURIComponent(`${lon},${lat}`)}`;
  const data = (await fetchJsonWithTimeout(arcUrl)) as {
    address?: { LongLabel?: string; Match_addr?: string; PlaceName?: string; Address?: string };
  } | null;

  const address =
    data?.address?.LongLabel || data?.address?.Match_addr || `${lat}, ${lon}`;
  const name =
    data?.address?.PlaceName ||
    data?.address?.Address ||
    address.split(",")[0]?.trim() ||
    "Pinned Location";

  return {
    id: `gps_${lat}_${lon}`,
    name,
    address,
    lat,
    lon,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lon}`)}`,
    embedQuery: `${lat},${lon}`,
    source: "arcgis",
  };
}

async function resolveGoogleMapsUrl(rawUrl: string): Promise<PlaceResult | null> {
  try {
    let finalUrl = rawUrl.trim();
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(finalUrl)) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(finalUrl, { redirect: "follow", signal: ctrl.signal });
      clearTimeout(t);
      if (res.url) finalUrl = res.url;
    }

    const coordMatch =
      finalUrl.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      finalUrl.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      finalUrl.match(/[?&]query=(-?\d+\.\d+),(-?\d+\.\d+)/);

    const placeMatch = finalUrl.match(/\/maps\/place\/([^/@?]+)/);
    const placeFromPath = placeMatch?.[1] ? decodeURIComponent(placeMatch[1].replace(/\+/g, " ")) : "";

    if (coordMatch?.[1] && coordMatch?.[2]) {
      const lat = coordMatch[1];
      const lon = coordMatch[2];
      const rev = await reverseGeocode(lat, lon);
      return {
        ...rev,
        name: placeFromPath || rev.name,
        mapsUrl: rawUrl.trim(),
      };
    }

    return {
      id: "gmaps-pasted",
      name: placeFromPath || "Google Maps Pin",
      address: placeFromPath || rawUrl.trim(),
      lat: null,
      lon: null,
      mapsUrl: rawUrl.trim(),
      embedQuery: placeFromPath || rawUrl.trim(),
      source: "google",
    };
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const lat = req.nextUrl.searchParams.get("lat")?.trim();
  const lon = req.nextUrl.searchParams.get("lon")?.trim();
  if (lat && lon) {
    const pinned = await reverseGeocode(lat, lon);
    return NextResponse.json({ results: [pinned] });
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }

  // If user pasted a direct Google Maps link (including maps.app.goo.gl short links from phone!)
  if (/^https?:\/\/(www\.)?(google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(q)) {
    const resolved = await resolveGoogleMapsUrl(q);
    if (resolved) {
      return NextResponse.json({ results: [resolved] });
    }
  }

  const googleKey =
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

  let combined: PlaceResult[] = [];

  if (googleKey) {
    const googleHits = await searchGooglePlaces(q, googleKey);
    combined.push(...googleHits);
  }

  if (combined.length < 5) {
    const [arcHits, photonHits] = await Promise.all([searchArcGis(q), searchPhoton(q)]);
    combined.push(...arcHits, ...photonHits);
  }

  // Deduplicate by normalized address
  const seen = new Set<string>();
  const deduped: PlaceResult[] = [];
  for (const item of combined) {
    const key = item.address.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 48);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
    if (deduped.length >= 8) break;
  }

  // Always offer an exact Google Maps option for ANY custom open corner / street name
  const directMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
  deduped.push({
    id: "gmaps-exact-query",
    name: `Use "${q}" on Google Maps`,
    address: "Connect directly to Google Maps for this exact spot",
    lat: null,
    lon: null,
    mapsUrl: directMapsUrl,
    embedQuery: q,
    source: "direct",
  });

  return NextResponse.json({
    googleDirectEnabled: Boolean(googleKey),
    results: deduped,
  });
}
