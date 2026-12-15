// Converts the readable hero export (`*.held.json`, format "unbound-held-lesbar") into the internal hero JSON, so that
// preview, data copy and repository work the same for both sources. That format uses German names instead of keys.
// Pure, no Obsidian.
import { ATTR_KEYS } from "../engine/types";
import { TALENT_BY_KEY } from "./keys";
import { HERO_SCHEMA, HeroJson } from "./model";

export const HELD_FORMAT = "unbound-held-lesbar";
export const HELD_VERSION = 1;

/** Full attribute names in the order of ATTR_KEYS (MU KL IN CH FF GE KO KK). */
const ATTR_NAMES = ["Mut", "Klugheit", "Intuition", "Charisma", "Fingerfertigkeit", "Gewandtheit", "Konstitution", "Körperkraft"];

/** Talent names that differ from the plugin's list (normalized spelling -> plugin name). */
const TALENT_ALIASES: Record<string, string> = { fährtensuche: "Fährtensuchen" };

const ENERGIES: Record<string, "lep" | "asp" | "schip"> = { lebensenergie: "lep", astralenergie: "asp", schicksalspunkte: "schip" };

const DERIVED: Record<string, string> = {
  Initiative: "ini",
  Ausweichen: "aw",
  Seelenkraft: "sk",
  Zähigkeit: "zk",
  Geschwindigkeit: "gs",
  Wundschwelle: "wundschwelle",
};

/** Filled lists the import cannot use: reported instead of dropped silently. */
const NOT_IMPORTED: [field: string, label: string][] = [
  ["liturgien", "Liturgien"],
  ["ausruestung", "Ausrüstung (auch Waffen und Rüstungen)"],
];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown): string => (typeof v === "string" ? v.normalize("NFC").trim() : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
/** Case, spaces and punctuation do not matter ("Brett- & Glücksspiel" = "Brett-& Glücksspiel"). */
const norm = (s: string): string => s.normalize("NFC").toLowerCase().replace(/[^a-zäöüß]/g, "");

const TALENT_KEYS = new Map(TALENT_BY_KEY.map((t, i) => [norm(t.name), i]));
const talentKey = (name: string): number | undefined => TALENT_KEYS.get(norm(TALENT_ALIASES[norm(name)] ?? name));

export const isHeldJson = (json: unknown): json is Obj => isObj(json) && json.format === HELD_FORMAT;

/** The export has no id. One derived from the name lets a later import find the same note and data copy again. */
export const heldUid = (name: string): string => `held-${name.normalize("NFC").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")}`;

export type HeldResult = { ok: true; json: HeroJson; warnings: string[] } | { ok: false; error: string };

export function convertHeld(json: Obj): HeldResult {
  const warnings: string[] = [];
  const name = text(json.name);
  if (!name) return { ok: false, error: "Feld 'name' fehlt." };
  if (json.version !== HELD_VERSION) warnings.push(`Unbekannte Formatversion ${JSON.stringify(json.version) ?? "(fehlt)"} (erwartet ${HELD_VERSION}). Werte bitte prüfen.`);

  /** `{name, wert}` entries; anything else is reported. */
  const named = (field: string, label: string): { name: string; value: number }[] => {
    const out: { name: string; value: number }[] = [];
    for (const e of list(json[field])) {
      const n = isObj(e) ? text(e.name) : text(e);
      if (isObj(e) && n && isNum(e.wert)) out.push({ name: n, value: e.wert });
      else warnings.push(`${label} „${n || "ohne Namen"}“ hat keinen lesbaren Wert und wird nicht übernommen.`);
    }
    return out;
  };

  // missing attributes or LeP would overwrite the note with 0
  const attrs = new Map(named("eigenschaften", "Eigenschaft").map((a) => [norm(a.name), a.value]));
  const missing = ATTR_NAMES.filter((n) => !attrs.has(norm(n)));
  if (missing.length) return { ok: false, error: `Eigenschaften fehlen: ${missing.join(", ")}.` };

  const pools: Partial<Record<"lep" | "asp" | "schip", { value: number; valueMax: number }>> = {};
  for (const e of list(json.energien)) {
    if (!isObj(e)) continue;
    const n = text(e.name);
    const target = ENERGIES[norm(n)];
    if (!target) warnings.push(`Energie „${n || "ohne Namen"}“ wird nicht übernommen (bei Bedarf von Hand eintragen).`);
    else if (isNum(e.maximum)) pools[target] = { value: isNum(e.aktuell) ? e.aktuell : e.maximum, valueMax: e.maximum };
  }
  if (!pools.lep) return { ok: false, error: "Lebensenergie fehlt." };
  if (!pools.schip) warnings.push("Schicksalspunkte fehlen im Export und werden als 0 übernommen.");

  const derivedSource = isObj(json.abgeleitet) ? json.abgeleitet : {};
  const derived: Record<string, number> = {};
  for (const [label, key] of Object.entries(DERIVED)) {
    const v = derivedSource[label];
    if (isNum(v)) derived[key] = v;
    else warnings.push(`${label} fehlt im Export und wird als 0 übernommen.`);
  }

  const charSkills: { key: number; value: number }[] = [];
  for (const t of named("talente", "Talent")) {
    const key = talentKey(t.name);
    if (key === undefined) warnings.push(`Unbekanntes Talent „${t.name}“ (FW ${t.value}) wird nicht übernommen.`);
    else charSkills.push({ key, value: t.value });
  }

  for (const [field, label] of NOT_IMPORTED) {
    const n = list(json[field]).length;
    if (n) warnings.push(`${label}: ${n} ${n === 1 ? "Eintrag wird" : "Einträge werden"} nicht übernommen (bitte von Hand ergänzen).`);
  }

  return {
    ok: true,
    warnings,
    json: {
      schema: HERO_SCHEMA,
      quelle: HELD_FORMAT,
      character: {
        uid: heldUid(name),
        characterName: name,
        callName: text(json.rufname) || name,
        attributes: ATTR_KEYS.map((_, key) => ({ key, value: attrs.get(norm(ATTR_NAMES[key])) })),
        ...pools,
        ...derived,
        charSkills,
        charCombatSkills: named("kampftechniken", "Kampftechnik"),
        charMysticalSkills: named("zauber", "Zauber"),
      },
    },
  };
}
