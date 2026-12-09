// Prefix -> state/UT. Longest prefix wins (3-digit overrides before 2-digit defaults).
const P3: Record<string, string> = {
  "110": "Delhi", "160": "Chandigarh", "403": "Goa", "605": "Puducherry", "673": "Kerala", "682": "Lakshadweep",
  "737": "Sikkim", "744": "Andaman and Nicobar Islands", "193": "Jammu and Kashmir",
  "194": "Ladakh", "244": "Uttarakhand", "246": "Uttarakhand", "247": "Uttar Pradesh", "248": "Uttarakhand",
  "249": "Uttarakhand", "262": "Uttarakhand", "263": "Uttarakhand", "790": "Arunachal Pradesh", "791": "Arunachal Pradesh",
  "792": "Arunachal Pradesh", "793": "Meghalaya", "794": "Meghalaya", "795": "Manipur", "796": "Mizoram",
  "797": "Nagaland", "798": "Nagaland", "799": "Tripura", "814": "Jharkhand", "815": "Jharkhand", "816": "Jharkhand",
  "817": "Jharkhand", "818": "Jharkhand", "819": "Jharkhand", "820": "Jharkhand", "821": "Bihar", "822": "Jharkhand",
  "825": "Jharkhand", "826": "Jharkhand", "827": "Jharkhand", "828": "Jharkhand", "829": "Jharkhand", "831": "Jharkhand",
  "832": "Jharkhand", "833": "Jharkhand", "834": "Jharkhand", "835": "Jharkhand", "500": "Telangana", "501": "Telangana",
  "502": "Telangana", "503": "Telangana", "504": "Telangana", "505": "Telangana", "506": "Telangana", "507": "Telangana",
  "508": "Telangana", "509": "Telangana", "396": "Dadra and Nagar Haveli and Daman and Diu",
};
const P2: Record<string, string> = {
  "12": "Haryana", "13": "Haryana", "14": "Punjab", "15": "Punjab", "16": "Punjab", "17": "Himachal Pradesh",
  "18": "Jammu and Kashmir", "19": "Jammu and Kashmir", "20": "Uttar Pradesh", "21": "Uttar Pradesh",
  "22": "Uttar Pradesh", "23": "Uttar Pradesh", "24": "Uttar Pradesh", "25": "Uttar Pradesh", "26": "Uttar Pradesh",
  "27": "Uttar Pradesh", "28": "Uttar Pradesh", "30": "Rajasthan", "31": "Rajasthan", "32": "Rajasthan",
  "33": "Rajasthan", "34": "Rajasthan", "36": "Gujarat", "37": "Gujarat", "38": "Gujarat", "39": "Gujarat",
  "40": "Maharashtra", "41": "Maharashtra", "42": "Maharashtra", "43": "Maharashtra", "44": "Maharashtra",
  "45": "Madhya Pradesh", "46": "Madhya Pradesh", "47": "Madhya Pradesh", "48": "Madhya Pradesh",
  "49": "Chhattisgarh", "51": "Andhra Pradesh", "52": "Andhra Pradesh", "53": "Andhra Pradesh", "56": "Karnataka",
  "57": "Karnataka", "58": "Karnataka", "59": "Karnataka", "60": "Tamil Nadu", "61": "Tamil Nadu", "62": "Tamil Nadu",
  "63": "Tamil Nadu", "64": "Tamil Nadu", "67": "Kerala", "68": "Kerala", "69": "Kerala", "70": "West Bengal",
  "71": "West Bengal", "72": "West Bengal", "73": "West Bengal", "74": "West Bengal", "75": "Odisha", "76": "Odisha",
  "77": "Odisha", "78": "Assam", "80": "Bihar", "81": "Bihar", "82": "Bihar", "83": "Jharkhand", "84": "Bihar",
  "85": "Bihar",
};

export function stateFromPincode(pin?: string | null): string | null {
  const p = (pin ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(p) || p[0] === "0" || p[0] === "9") return null;
  if (p.startsWith("11")) return "Delhi";
  return P3[p.slice(0, 3)] ?? P2[p.slice(0, 2)] ?? null;
}

// Metro prefixes: Delhi/NCR, Mumbai MMR, Bengaluru, Chennai, Kolkata, Hyderabad, Pune, Ahmedabad.
const TIER1 = new Set([
  "110", "121", "122", "201", "400", "401", "410", "421", "560", "600", "700", "500", "501", "411", "412", "380", "382",
]);
// State capitals / large cities mapped by 3-digit prefix.
const TIER2 = new Set([
  "160", "226", "302", "462", "452", "440", "395", "390", "641", "682", "695", "751", "800", "834", "492", "248", "171",
  "180", "190", "781", "530", "520", "625", "208", "221", "211", "282", "250", "141", "143", "324", "342", "313", "422",
  "431", "360", "575", "570", "403", "605", "620", "831", "370", "751", "506", "700", "741",
]);

export function cityTier(pin?: string | null): 1 | 2 | 3 | null {
  const p = (pin ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(p)) return null;
  const k = p.slice(0, 3);
  if (TIER1.has(k)) return 1;
  return TIER2.has(k) ? 2 : 3;
}
