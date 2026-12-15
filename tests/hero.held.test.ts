import fs from "fs";
import { describe, expect, it } from "vitest";
import { renderSpielwerte } from "../src/hero/block";
import { diffHeroes } from "../src/hero/diff";
import { convertHeld, heldUid, isHeldJson } from "../src/hero/held";
import { collectKeys, emptyMapping } from "../src/hero/mapping";
import { HeroJson, heroToCombatant, parseHero, validateHeroJson } from "../src/hero/model";

const held = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  format: "unbound-held-lesbar",
  version: 1,
  name: "Alrike Waldgrün",
  rufname: "Alrike",
  eigenschaften: ["Mut", "Klugheit", "Intuition", "Charisma", "Fingerfertigkeit", "Gewandtheit", "Konstitution", "Körperkraft"].map((name, i) => ({ name, wert: 8 + i })),
  energien: [
    { name: "Lebensenergie", aktuell: 20, maximum: 27 },
    { name: "Schicksalspunkte", aktuell: 3, maximum: 3 },
  ],
  abgeleitet: { Initiative: 14, Ausweichen: 7, Wundschwelle: 6, Seelenkraft: 1, Zähigkeit: 2, Geschwindigkeit: 8 },
  talente: [
    { name: "Fährtensuche", wert: 9 },
    { name: "Brett- & Glücksspiel", wert: 3 },
  ],
  kampftechniken: [{ name: "Bögen", wert: 12 }],
  zauber: [],
  liturgien: [],
  ausruestung: [],
  ...over,
});

const convert = (over: Record<string, unknown> = {}) => {
  const r = convertHeld(held(over));
  if (!r.ok) throw new Error(r.error);
  return { ...r, hero: parseHero(r.json, emptyMapping()) };
};

describe("held.json conversion", () => {
  it("recognizes the format", () => {
    expect(isHeldJson(held())).toBe(true);
    expect(isHeldJson({ schema: "dsa-heldenschmiede-character" })).toBe(false);
    expect(isHeldJson(null)).toBe(false);
  });
  it("maps all values and survives the stored copy", () => {
    const { json, hero, warnings } = convert();
    expect(warnings).toEqual([]);
    expect(validateHeroJson(json)).toBeNull();
    expect(hero).toMatchObject({ name: "Alrike Waldgrün", callName: "Alrike", ini: 14, aw: 7, sk: 1, zk: 2, gs: 8, wundschwelle: 6 });
    expect(hero.attributes).toEqual({ MU: 8, KL: 9, IN: 10, CH: 11, FF: 12, GE: 13, KO: 14, KK: 15 });
    expect(hero.lep).toEqual({ value: 20, max: 27 });
    expect(hero.asp.max).toBe(0);
    expect(hero.talents).toEqual({ Fährtensuchen: 9, "Brett- & Glücksspiel": 3 });
    expect(hero.combatTechniques).toEqual({ Bögen: 12 });
    expect(heroToCombatant(hero)).toMatchObject({ lepMax: 27, iniBase: 14, vw: 7 });
    expect(diffHeroes(hero, parseHero(JSON.parse(JSON.stringify(json)) as HeroJson))).toEqual([]);
  });
  it("needs no mapping entries", () => {
    const { json, hero } = convert({ zauber: [{ name: "Ignifaxius", wert: 7 }], energien: [{ name: "Lebensenergie", maximum: 25 }, { name: "Astralenergie", maximum: 30 }, { name: "Schicksalspunkte", maximum: 3 }] });
    expect(hero.spells).toMatchObject([{ label: "Ignifaxius", value: 7, resolved: true }]);
    expect(hero.asp.max).toBe(30);
    expect(Object.values(collectKeys(json.character!)).flat()).toEqual([]);
  });
  it("id is stable for the same name", () => {
    expect(convert().hero.uid).toBe(heldUid("Alrike Waldgrün"));
    expect(heldUid("Alrike Waldgrün")).toBe("held-alrike-waldgrün");
  });
  it("shows combat techniques in note and preview", () => {
    expect(renderSpielwerte(convert().hero)).toContain("| Bögen | 12 |");
    const next = convert({ kampftechniken: [{ name: "Bögen", wert: 13 }] }).hero;
    expect(diffHeroes(convert().hero, next)).toEqual(["Bögen 12 → 13"]);
  });
  it("reports what it cannot take over", () => {
    const { warnings } = convert({
      version: 2,
      talente: [{ name: "Jonglieren", wert: 4 }],
      zauber: ["Ignifaxius"],
      liturgien: [{ name: "Segen", wert: 1 }],
      ausruestung: [{ name: "Kurzbogen" }, { name: "Dolch" }],
      abgeleitet: {},
    });
    for (const s of ["Formatversion 2", "Jonglieren", "Ignifaxius", "Liturgien: 1 Eintrag", "2 Einträge", "Initiative fehlt"]) expect(warnings.join("\n")).toContain(s);
  });
  it("rejects files whose gaps would overwrite the note with 0", () => {
    expect(convertHeld(held({ name: "" })).ok).toBe(false);
    expect(convertHeld(held({ eigenschaften: [{ name: "Mut", wert: 12 }] }))).toMatchObject({ ok: false, error: expect.stringContaining("Klugheit") as string });
    expect(convertHeld(held({ energien: [] })).ok).toBe(false);
  });
});

// optional: a real export (DSA_HELD_JSON=/path/to/hero.held.json npm test)
const file = process.env.DSA_HELD_JSON ?? "";
describe.skipIf(!file || !fs.existsSync(file))("real held.json (read-only, DSA_HELD_JSON)", () => {
  it("imports without warnings", () => {
    const json = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const r = convertHeld(json);
    if (!r.ok) throw new Error(r.error);
    const hero = parseHero(r.json);
    console.log(renderSpielwerte(hero));
    expect(r.warnings).toEqual([]);
    expect(Object.keys(hero.talents)).toHaveLength((json.talente as unknown[]).length);
  });
});
