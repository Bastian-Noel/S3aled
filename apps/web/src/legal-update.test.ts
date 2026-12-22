import { describe, expect, it } from "vitest";
import { LEGAL_DOCUMENTS, citedValues, fillValues, legalTemplate, TO_FILL } from "./legal-templates";
import { REGION_IDS, tooSlowFor } from "./legal-regions";
import { proposeUpdate } from "./legal-update";

const france = { country: "FR", regions: ["EU"] as const };
const privacy = (regions: Array<(typeof REGION_IDS)[number]>, country = "FR") => legalTemplate("privacy", { country, regions });

describe("legal texts", () => {
  it("adds lines for the chosen regions only", () => {
    const base = privacy(["EU"]);
    for (const other of ["Californie", "DMCA", "Brésil", "Suisse", "Royaume-Uni", "Canada"]) expect(base).not.toContain(other);
    const all = privacy([...REGION_IDS]);
    expect(all.match(/Californie/gu)).toHaveLength(1);
    expect(all).toContain("DMCA");
    expect(privacy([])).not.toContain("Selon votre pays");
    expect(privacy(["EU"], "US")).toContain("article 27");
    expect(base).not.toContain("article 27");
  });

  it("cites settings instead of copying them", () => {
    const values = { service: "Dépôt Acme", "duree-journal": "12 jours" };
    expect(fillValues(privacy(["EU"]), values)).toContain("- Journal : 12 jours.");
    expect(fillValues("{{inconnu}} {{service}}", values)).toBe("{{inconnu}} Dépôt Acme");
    const breach = LEGAL_DOCUMENTS.find((item) => item.id === "breach")!.text({ country: "FR", regions: ["EU", "BR"] }, [], "EU");
    expect(breach).toContain("72 heures"); expect(breach).toContain("3 jours ouvrés"); expect(breach).not.toContain("Californie");
    const list = LEGAL_DOCUMENTS.find((item) => item.id === "processors")!.text({ ...france, regions: ["EU"] }, [{ label: "Un", provider: "A" }, { label: "Deux", provider: "B" }], "EU");
    expect(list).toContain("« Un »"); expect(list).toContain("« Deux »");
    expect(citedValues(list)).toContain("sauvegardes");
  });

  it("warns for each region that answers sooner", () => {
    expect(tooSlowFor(["EU"], 30)).toEqual([]);
    expect(tooSlowFor(["EU", "US", "BR"], 31)).toEqual(["EU", "BR"]);
    expect(tooSlowFor(["EU", "US", "BR"], 30)).toEqual(["BR"]);
  });
});

describe("proposed update", () => {
  it("adds a region and keeps what was typed and rewritten", () => {
    const model = privacy(["EU"]);
    const mine = model.replace("- Notre hébergeur : [À compléter : hébergeur du serveur].", "- Notre hébergeur : OVH, Roubaix.").replace("## Pourquoi", "## Pourquoi, en clair").replace("- Un seul cookie", "- Aucun");
    const { text, left } = proposeUpdate(mine, model, privacy(["EU", "UK"]));
    expect(text).toContain("OVH, Roubaix"); expect(text).toContain("## Pourquoi, en clair");
    expect(text).toContain("Information Commission"); expect(left).toEqual([]);
    expect(proposeUpdate(text, privacy(["EU", "UK"]), privacy(["EU"])).text).toBe(mine);
  });

  it("carries a typed answer into the new line", () => {
    const { text } = proposeUpdate("Adresse : 3 rue Haute", "Adresse : [À compléter : adresse]", "Siège : [À compléter : adresse]");
    expect(text).toBe("Siège : 3 rue Haute");
  });

  it("leaves a rewritten passage alone and says so", () => {
    const { text, left } = proposeUpdate("Notre règle à nous.", "Ancienne règle.", "Nouvelle règle.");
    expect([text, left]).toEqual(["Notre règle à nous.", ["Nouvelle règle."]]);
  });

  it("turns copied durations of an older text into live values, and adds the missing part", () => {
    const next = privacy(["EU"]);
    const old = fillValues(next, { "duree-journal": "90 jours", service: "S3aled", responsable: "Acme", contact: "a@b.test" }).replace(/## Selon votre pays[\s\S]*?(?=## Cookies)/u, "");
    const { text } = proposeUpdate(old, undefined, next);
    expect(text).toContain("- Journal : {{duree-journal}}."); expect(text).toContain("## Selon votre pays");
    expect(proposeUpdate("Texte entièrement à moi.", undefined, next).text).toBe("Texte entièrement à moi.");
    expect(TO_FILL.test(next)).toBe(true);
  });
});
