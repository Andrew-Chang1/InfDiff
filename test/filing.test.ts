import { expect, it } from "vitest";
import { computePatch } from "@/lib/core";
import { sampleMap } from "@/lib/seed";

/** Title, page text, and the topics that would be right. "Unsorted" means nothing fits. */
const OFFICE: [string, string, string][] = [
  ["Expense reports hold up month end","","Unsorted"],
  ["Q1 budget freeze on contractors","","Unsorted"],
  ["Parental leave policy for 2027","","Unsorted"],
  ["NDA template: use version 4","","Unsorted"],
  ["Client feedback from workshop","","Unsorted"],
  ["New logo spacing rules","","Unsorted"],
  ["Quarterly budget template","","Unsorted"],
  ["Supplier contract renewal checklist","","Unsorted"],
  ["Office move: packing list and dates","","Unsorted"],
  ["Travel booking changes from March","","Unsorted"],
  ["Annual performance review timeline","","Unsorted"],
  ["Data retention rules for customer records","","Unsorted"],
  ["Why we should raise our prices","","Pricing"],
  ["Competitor pricing page teardown","","Pricing|Competitors"],
  ["Per-seat pricing is dying","","Pricing"],
  ["Freemium","Freemium is a pricing strategy by which a basic product or service is provided free of charge, but money is charged for additional features, services. Free plans and paid plans. The pricing model is common in software. Critics say freemium pricing hides costs.","Pricing"],
  ["Onboarding emails that work","","Onboarding"],
  ["A rival launches AI search","","Competitors|Search"],
  ["Semantic search explained","Semantic search ranks results by meaning rather than keywords. Queries and search results are matched.","Search"],
  ["Meeting-free Fridays","Fewer meetings and more written updates.","How we work"],
  ["How to write decision records","","How we work"],
  ["Improving search relevance","","Search"],
  ["First-week onboarding checklist","","Onboarding"]];

it.each(OFFICE)("files %s", (title, text, right) => {
  const patch = computePatch(sampleMap(), { type: "add", draft: { url: null, title, site: "", text, note: "", by: "Ann" } });
  const { topic } = patch.pieces[0];
  expect(right.split("|")).toContain(topic);
  if (topic === "Unsorted") expect(patch.links).toEqual([]);
});
