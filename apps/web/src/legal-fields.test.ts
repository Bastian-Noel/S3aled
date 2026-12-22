import { describe, expect, it } from "vitest";
import type { LegalSettings } from "./care-api";
import { roundTop } from "./admin-statistics";
import { answerPage, HOSTS, legalFields, OWN_SERVER, readHost, startPage, writeHost } from "./legal-fields";
import { COUNTRIES } from "./legal-regions";
import { legalTemplate, TO_FILL } from "./legal-templates";

const blank = { published: false, text: "" };
const empty = (country = "FR"): LegalSettings => ({ publisher: "Acme", contactEmail: "a@acme.test", contactText: "", country, regions: ["EU"], answerDays: 30, reportsEnabled: true, privacyRequestsEnabled: true, pages: { notice: blank, privacy: blank, terms: blank } });
const pages = ["notice", "privacy", "terms"] as const;
const field = (page: (typeof pages)[number], legal: LegalSettings, label: string) => legalFields(page, legal).fields.find((item) => item.label === label)!;

describe("legal fields", () => {
  it("asks every passage of every proposed text, and leaves none once answered", () => {
    for (const [country] of COUNTRIES) for (const page of pages) {
      let legal = startPage(page, empty(country));
      const count = legalFields(page, legal).fields.length;
      expect(count).toBe(legalTemplate(page, legal).match(/\[À compléter/gu)?.length ?? 0);
      for (let index = 0; index < count; index++) legal = answerPage(page, legal, legalFields(page, legal).fields[index]!, `Réponse ${index}, a. b : (c) $& ${index}`);
      expect(TO_FILL.test(legal.pages[page].text)).toBe(false);
      expect(legalFields(page, legal).fields.map((item) => item.value)).toEqual(Array.from({ length: count }, (_, index) => `Réponse ${index}, a. b : (c) $& ${index}`));
      // Emptied one by one, the text is the proposed one again.
      for (let index = 0; index < count; index++) legal = answerPage(page, legal, legalFields(page, legal).fields[index]!, "");
      expect(legal.pages[page].text).toBe(legalTemplate(page, legal));
    }
  });

  it("leaves what was rewritten by hand", () => {
    const legal = startPage("notice", empty());
    const text = legal.pages.notice.text.replace(/Téléphone : .*/u, "Appelez le [À compléter : numéro] le matin").replace("## Hébergement", "Un mot à nous.\n\n## Hébergement");
    const edited = { ...legal, pages: { ...legal.pages, notice: { ...legal.pages.notice, text } } };
    expect(legalFields("notice", edited).elsewhere).toBe(1);
    const answered = answerPage("notice", edited, field("notice", edited, "Adresse"), "1 rue du Port");
    expect(answered.pages.notice.text).toBe(text.replace(/Adresse : .*/u, "Adresse : 1 rue du Port"));
  });

  it("asks the server's host once for two pages", () => {
    let legal = startPage("privacy", startPage("notice", empty()));
    legal = answerPage("notice", legal, field("notice", legal, "Hébergeur du serveur"), writeHost(HOSTS[0]!));
    expect(field("privacy", legal, "Hébergeur du serveur").value).toBe("OVH SAS");
    // Its telephone is still missing: the page cannot be published yet.
    expect(TO_FILL.test(field("notice", legal, "Hébergeur du serveur").value)).toBe(true);
    legal = answerPage("notice", legal, field("notice", legal, "Hébergeur du serveur"), OWN_SERVER);
    expect(field("privacy", legal, "Hébergeur du serveur").value).toBe("{{responsable}}, sur son propre serveur");
    legal = answerPage("privacy", legal, field("privacy", legal, "Hébergeur du serveur"), "Un autre");
    legal = answerPage("notice", legal, field("notice", legal, "Hébergeur du serveur"), writeHost(HOSTS[4]!));
    expect(field("privacy", legal, "Hébergeur du serveur").value).toBe("Un autre");
    expect(startPage("privacy", legal).pages.privacy.text).toContain("Notre hébergeur : Hetzner Online GmbH.");
    for (const host of [...HOSTS, { name: "X", address: "", phone: "" }, { name: "", address: "1, rue A", phone: "" }]) expect(readHost(writeHost(host))).toEqual(host);
  });

  it("gives charts a round scale", () => {
    expect([roundTop(0, false), roundTop(7, false), roundTop(20, false), roundTop(130, false)]).toEqual([1, 10, 20, 200]);
    expect(roundTop(3.2 * 1024 ** 3, true)).toBe(5 * 1024 ** 3);
  });
});
