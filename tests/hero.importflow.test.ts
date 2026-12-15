import { beforeEach, describe, expect, it, vi } from "vitest";
import type DsaMeisterwerkzeugPlugin from "../src/main";

const ui = vi.hoisted(() => ({ offered: [] as string[], preview: null as null | { lines: string[]; warnings: string[]; stubs: string[] }, notices: [] as string[] }));
vi.mock("obsidian", () => ({
  Notice: class {
    constructor(m: string) {
      ui.notices.push(m);
    }
  },
  TFile: class {},
  normalizePath: (p: string) => p,
}));
vi.mock("../src/hero/modals", () => ({
  NEW_HERO: "__new__",
  pick: (_: unknown, items: string[]) => {
    ui.offered = items;
    return Promise.resolve(items.find((i) => i.endsWith(".held.json")) ?? null);
  },
  promptText: () => Promise.resolve(""),
  targetModal: (_: unknown, __: string, c: { path: string; auto: boolean }[]) => Promise.resolve(c.find((x) => x.auto)?.path ?? null),
  previewModal: (_: unknown, o: typeof ui.preview) => {
    ui.preview = o;
    return Promise.resolve(true);
  },
}));
import { importHero } from "../src/hero/importFlow";
import { HeroRepository } from "../src/hero/repository";

const DATA = "Helden/_Daten";
const exported = {
  format: "unbound-held-lesbar",
  version: 1,
  name: "Alrike",
  eigenschaften: ["Mut", "Klugheit", "Intuition", "Charisma", "Fingerfertigkeit", "Gewandtheit", "Konstitution", "Körperkraft"].map((name) => ({ name, wert: 12 })),
  energien: [{ name: "Lebensenergie", aktuell: 27, maximum: 27 }, { name: "Schicksalspunkte", aktuell: 3, maximum: 3 }],
  abgeleitet: { Initiative: 14, Ausweichen: 7, Wundschwelle: 6, Seelenkraft: 1, Zähigkeit: 1, Geschwindigkeit: 8 },
  talente: [{ name: "Klettern", wert: 8 }],
  kampftechniken: [{ name: "Bögen", wert: 12 }],
};

function setup() {
  const files = new Map<string, string>([
    [`${DATA}/alrike.held.json`, JSON.stringify(exported)],
    [`${DATA}/Gwyn.dsahero.json`, "{}"],
    ["gwyn.dsahero.json", "{}"],
    ["Helden/Alrike.md", "# Alrike\n\nEigener Text\n"],
  ]);
  const fm: Record<string, unknown> = { typ: "sc", MU: null };
  const file = (path: string) => ({ path, name: path.split("/").pop()!, basename: path.split("/").pop()!.replace(/\.md$/, "") });
  const app = {
    vault: {
      getFiles: () => [...files.keys()].map(file),
      getMarkdownFiles: () => [...files.keys()].filter((f) => f.endsWith(".md")).map(file),
      getFileByPath: (p: string) => (files.has(p) ? file(p) : null),
      create: (p: string, text: string) => Promise.resolve(void files.set(p, text)),
      modify: (f: { path: string }, text: string) => Promise.resolve(void files.set(f.path, text)),
      getAbstractFileByPath: (p: string) => ([...files.keys()].some((f) => f.startsWith(p + "/")) ? {} : null),
      process: (f: { path: string }, fn: (s: string) => string) => Promise.resolve(void files.set(f.path, fn(files.get(f.path)!))),
      adapter: {
        exists: (p: string) => Promise.resolve([...files.keys()].some((f) => f === p || f.startsWith(p + "/"))),
        read: (p: string) => Promise.resolve(files.get(p)!),
        write: (p: string, t: string) => Promise.resolve(void files.set(p, t)),
        list: (d: string) => Promise.resolve({ files: [...files.keys()].filter((f) => f.startsWith(d + "/")), folders: [] }),
      },
    },
    metadataCache: { getFileCache: () => ({ frontmatter: fm }) },
    fileManager: { processFrontMatter: (_: unknown, fn: (f: typeof fm) => void) => Promise.resolve(fn(fm)) },
  };
  const heroes = new HeroRepository(app as never, { dataFolder: () => DATA, mappingFile: () => `${DATA}/keys.json` });
  const plugin = { app, heroes, settings: { heroDataFolder: DATA, mappingFile: `${DATA}/keys.json`, heroesFolder: "Helden", heroTemplate: "" } };
  return { files, fm, heroes, plugin: plugin as unknown as DsaMeisterwerkzeugPlugin };
}

describe("importHero with a .held.json", () => {
  beforeEach(() => void (ui.notices.length = 0));
  it("offers the export even inside the data folder and updates note and data copy", async () => {
    const { files, fm, heroes, plugin } = setup();
    await importHero(plugin);
    expect(ui.offered).toEqual([`${DATA}/alrike.held.json`, "gwyn.dsahero.json"]);
    expect(ui.preview).toMatchObject({ warnings: [], stubs: [] });
    expect(fm).toMatchObject({ MU: 12, LeP: 27, INI: 14, heldenschmiede_uid: "held-alrike" });
    const note = files.get("Helden/Alrike.md")!;
    expect(note).toContain("Eigener Text");
    expect(note).toContain("| Klettern | MU/GE/KK | 8 |");
    expect(heroes.getByName("Alrike")).toMatchObject({ notePath: "Helden/Alrike.md", dataPath: `${DATA}/Alrike.dsahero.json` });
    expect(files.get(`${DATA}/alrike.held.json`)).toBe(JSON.stringify(exported));

    // importing the unchanged export again finds the same hero and changes nothing
    await importHero(plugin);
    expect(ui.preview!.lines).toEqual([]);
    expect([...files.keys()].filter((f) => f.endsWith(".dsahero.json"))).toHaveLength(3);
  });
  it("keeps the id of a note that is already linked to a Heldenschmiede hero", async () => {
    const { files, fm, heroes, plugin } = setup();
    fm.heldenschmiede_uid = "uid-old";
    const old = { schema: "dsa-heldenschmiede-character", character: { uid: "uid-old", characterName: "Alrike" } };
    files.set(`${DATA}/Alrike.dsahero.json`, JSON.stringify(old));
    await importHero(plugin);
    expect(ui.preview!.warnings).toEqual([]);
    expect(fm.heldenschmiede_uid).toBe("uid-old");
    const all = heroes.all().filter((h) => h.name === "Alrike");
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ uid: "uid-old", notePath: "Helden/Alrike.md", lep: { max: 27 } });
  });
});
