import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { extract, isPublicAddress, readHtml } from "@/lib/extract";

it("refuses private and reserved addresses", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "172.20.0.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "2002:7f00:1::"])
    expect(isPublicAddress(ip), ip).toBe(false);
  for (const ip of ["93.184.216.34", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  for (const url of ["http://127.0.0.1/", "http://localhost/", "http://[::1]/", "http://2130706433/", "http://169.254.169.254/latest", "file:///etc/passwd", "http://example.com:6379/"])
    await expect(extract(url), url).rejects.toThrow();
});

it("drops the site's own name from titles", () => {
  const t = (title: string) => readHtml(`<title>${title}</title>`, new URL("https://en.wikipedia.org/x")).title;
  expect(t("Freemium - Wikipedia")).toBe("Freemium");
  expect(t("Pricing - the hard part")).toBe("Pricing - the hard part");
});

it("reads title, site and opening text", () => {
  const page = readHtml(
    `<html><head><title>Fallback</title><meta property="og:title" content="A &amp; B"><meta name="description" content="Short."></head>
     <body><nav><p>${"menu ".repeat(20)}</p></nav><article><p>${"Body text here. ".repeat(6)}</p><script>bad()</script></article></body></html>`,
    new URL("https://www.site.com/x"),
  );
  expect(page).toMatchObject({ title: "A & B", site: "site.com" });
  expect(page.text).toMatch(/^Short\. Body text/);
  expect(page.text).not.toMatch(/menu|bad/);
});
