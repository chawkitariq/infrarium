import { _electron, expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { standIn } from "./ai";
import { mixed } from "./mixed";

const root = join(import.meta.dirname, "..");
const shots = join(root, "test-results");
let app: ElectronApplication, page: Page, folder: string, data: string;
const errors: string[] = [];
const KEY = "sk-seeded-never-shown";

/** Every file with its content, to prove that nothing was changed. */
const contents = (dir: string) => Object.fromEntries(
  readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => [join(e.parentPath, e.name), readFileSync(join(e.parentPath, e.name), "latin1")]));

/** Answers the system's dialogs, which a test cannot click. */
const answer = (path: string, button: number) => app.evaluate(({ dialog }, [p, b]) => {
  dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [p as string] });
  dialog.showMessageBox = () => Promise.resolve({ response: b as number, checkboxChecked: false });
}, [path, button] as const);

test.beforeAll(async () => {
  folder = join(mkdtempSync(join(tmpdir(), "infrarium-e2e-")), "shop-website");
  cpSync(join(root, "..", "fixtures", "shop-website"), folder, { recursive: true });
  data = mkdtempSync(join(tmpdir(), "infrarium-data-"));
  // The sandbox cannot run as root, which only happens in containers.
  const args = process.getuid?.() === 0 ? [root, "--no-sandbox"] : [root];
  // Its own home, so that nobody's real SSH configuration is read. Port 1 of this computer answers nobody.
  const home = mkdtempSync(join(tmpdir(), "infrarium-home-"));
  mkdirSync(join(home, ".ssh"));
  writeFileSync(join(home, ".ssh", "config"), "Host lyon-server\n  HostName 127.0.0.1\n  Port 1\n");
  // Stands in for the command line of AWS: two accesses, one that ended.
  mkdirSync(join(home, ".aws"));
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, ".aws", "config"), "[default]\nregion = eu-west-3\n[profile company]\nregion = eu-west-3\n");
  writeFileSync(join(home, "bin", "aws"), `#!/bin/sh
case "$*" in
  *"--profile company"*) echo "Your session has expired. Please run aws login" >&2; exit 255;;
  "sts get-caller-identity"*) echo '{"Account":"222222222222","Arn":"arn:aws:iam::222222222222:root"}';;
  "ec2 describe-regions"*) echo '["eu-west-3"]';;
  "ec2 describe-vpcs"*) echo '[{"ID":"vpc-0aaaaaaaa","CIDR":"10.0.0.0/16","Default":false,"Tags":[{"Key":"Name","Value":"studio"}]}]';;
  "ec2 describe-subnets"*) echo '[{"ID":"subnet-0aaaaaaaa","VPC":"vpc-0aaaaaaaa","CIDR":"10.0.1.0/24","Zone":"eu-west-3a","Default":false,"Tags":null}]';;
  "ec2 describe-instances"*) echo '[{"ID":"i-0aaaaaaaa","Size":"t3.small","Subnet":"subnet-0aaaaaaaa","Zone":"eu-west-3a","Groups":[],"State":"running","Disks":[],"Tags":[{"Key":"Name","Value":"render-1"}]}]';;
  *) echo "An error occurred (AccessDenied) when calling it" >&2; exit 254;;
esac
`, { mode: 0o755 });
  // Where ssh ignores that home, the name does not exist anywhere either.
  app = await _electron.launch({ args, env: { ...process.env, HOME: home, USERPROFILE: home, PATH: `${join(home, "bin")}${delimiter}${process.env.PATH}`, INFRARIUM_USER_DATA: data, TEST_AI_KEY: KEY } as Record<string, string> });
  page = await app.firstWindow();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterAll(() => app.close());

test.describe.configure({ mode: "serial" });
const block = (name: string) => page.locator(".tag:not(.place):not(.exit)", { hasText: name });
const spot = (name: string) => page.locator(".tag.place", { hasText: name });
const button = (name: string | RegExp, exact = false) => page.getByRole("button", { name, exact });
const panel = () => page.locator(".dock .panel");
const dialog = () => page.locator(".dialog"); // a passing message is a dialog too for the page
const crumbs = () => page.getByLabel("Where you are");
const choose = async (within: Locator, label: string, option: string | RegExp) => {
  await within.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).click();
};
/** The list of what can be added, then one line of it. */
const adding = async (what?: string | RegExp) => {
  await page.getByRole("banner").getByRole("button", { name: "Add", exact: true }).click();
  if (what) await panel().getByRole("button", { name: what }).click();
};
/** The rare settings are folded. */
const advanced = () => page.getByRole("main").getByText("Advanced", { exact: true }).click();
/** Every movement of the camera is over. */
const still = () => page.waitForTimeout(1100);

test("imports the shop and shows the world the code describes", async () => {
  const before = contents(folder);
  await answer(folder, 0);
  await button("Look at an example first").click();
  await expect(page.getByText("This company is made up.")).toBeVisible();
  await expect(spot("Paris office")).toBeVisible();
  await button("List").click();
  await expect(page.getByText("This company is made up.")).toBeVisible(); // in every view
  await button("3D").click();
  await expect(button("Settings")).toHaveCount(0); // it cannot be mistaken for one's own world
  await still();
  await page.screenshot({ path: join(shots, "example.png") });
  await button("Add my own infrastructure").click();
  await expect(page.getByRole("heading", { name: "Where is your infrastructure?" })).toBeVisible();
  await page.screenshot({ path: join(shots, "start.png") });
  await button(/^OpenTofu or Terraform code/).click();
  await button("Choose a folder").click();
  // Two environments: none is chosen for the person.
  await expect(page.getByText("This folder holds 2 separate projects or environments")).toBeVisible();
  await expect(button("Add, read only")).toBeDisabled();
  await page.getByRole("checkbox", { name: "production" }).click();
  await button("Add 1, read only").click();
  await button("Continue").click();
  await expect(page.getByRole("heading", { name: "Activate your agent" })).toBeVisible();
  await button("Skip for now").click();
  // From the cloud down to the network, one click at a time.
  await expect(block("Internet")).toBeVisible();
  await spot("AWS").click();
  await spot("Paris").click();
  await expect(block("shop-production-images")).toBeVisible();
  await still();
  await page.screenshot({ path: join(shots, "world-3d.png") });
  await spot("shop-production").click();
  for (const name of ["Web server 1", "Web server 2", "NAT gateway", "Load balancer", "Database"]) await expect(block(name)).toBeVisible();
  await expect(crumbs()).toContainText("shop-production");
  expect(contents(folder)).toEqual(before);
});

test("the panel, the 2D view, the rules and the list agree", async () => {
  await block("Web server 1").click();
  await expect(panel()).toContainText("It runs programs.");
  await panel().getByText("Technical details").click();
  await expect(panel()).toContainText("t3.small");
  await expect(panel()).toContainText("Accepts port 3000 fromLoad balancer");
  await button("2D").click();
  await expect(block("Web server 2")).toBeVisible();
  await still();
  await page.screenshot({ path: join(shots, "world-2d.png") });
  await button("3D").click();
  await button("Simple view").click();
  await page.getByRole("menuitem", { name: "Open to the Internet" }).click();
  await expect(block("Load balancer")).toContainText("open, port 80");
  await expect(block("Database")).not.toContainText("open");
  await still();
  await page.screenshot({ path: join(shots, "access.png") });
  await button("Leave").click();
  await button("List").click();
  await expect(page.locator("tbody tr")).toHaveCount(5);
  await expect(page.locator("tr[aria-selected=true]")).toContainText("Web server 1");
  await page.getByLabel("Where you are").getByRole("button", { name: "Everything" }).click();
  await page.getByRole("checkbox", { name: "Also show the technical details" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(33);
  await page.screenshot({ path: join(shots, "list.png") });
  await button("3D").click();
  await page.getByRole("navigation", { name: "Places" }).getByRole("button", { name: "shop-production", exact: true }).click();
});

test("the keyboard stays on the name it chose", async () => {
  const name = button("Database", true);
  await name.focus();
  await page.keyboard.press("Enter");
  await expect(name).toHaveAttribute("aria-pressed", "true");
  await expect(name).toBeFocused();
});

test("an object can be picked in the picture itself", async () => {
  for (const view of ["2D", "3D"]) {
    await button(view).click();
    await block("Web server 1").click();
    await still();
    const label = (await block("Web server 2").boundingBox())!; // a name stands under its object
    await page.mouse.click(label.x + label.width / 2, label.y - 40);
    await expect(panel().getByRole("heading").first(), view).toHaveText("Web server 2");
  }
});

test("the wheel zooms out again, whatever has the focus", async () => {
  // As a hand does it: the mouse moves a little between the press and the release.
  const label = (await block("Web server 1").boundingBox())!, x = label.x + label.width / 2, y = label.y - 40;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.move(x + 1, y);
  await page.mouse.up();
  await expect(panel().getByRole("heading").first()).toHaveText("Web server 1");
  const up = async (times: number) => { for (let i = 0; i < times; i++) { await page.mouse.wheel(0, 240); await page.waitForTimeout(60); } };
  await up(12);
  await expect(crumbs()).not.toContainText("shop-production");
  await up(25);
  await expect(crumbs()).toHaveText("Everything");
  // Also over a name: closer and closer, until inside.
  await button("See it all").click();
  await still();
  await spot("AWS").hover();
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(60); }
  await expect(crumbs()).toContainText("AWS");
  await page.getByLabel("Where you are").getByRole("button", { name: "Everything" }).click();
  await button("See it all").click();
  await still();
});

test("the page has no Node, no token and no way out", async () => {
  const seen = await page.evaluate(async () => {
    const outside = await fetch("https://example.com").then(() => "reached", () => "blocked");
    const inline = await new Promise((done) => {
      const s = document.createElement("script");
      s.textContent = "window.injected = true";
      document.head.append(s);
      done((window as { injected?: boolean }).injected ?? false);
    });
    return { node: typeof (globalThis as { require?: unknown }).require + typeof (globalThis as { process?: unknown }).process, bridge: Object.keys(window.infrarium), outside, inline, opened: window.open("https://example.com") };
  });
  expect(seen).toEqual({ node: "undefinedundefined", bridge: ["look", "nextVersion", "restart", "pickFolder", "trust", "ask", "aiModels", "aiModelsOf", "aiKey", "aiAsk", "aiStop", "aiReset", "onAgent", "onEvent"], outside: "blocked", inline: false, opened: null });
  const ways = await page.evaluate(async () => {
    const [{ id }] = await (await fetch("/api/v1/projects")).json();
    const paths = [`/projects/${id}/trust`, `/projects/${id}/%74rust`, `/projects//${id}/trust`, `/projects/${id}/trust/`, `/projects/${id}/x/../trust`];
    return Promise.all(paths.map(async (p) => (await fetch(`/api/v1${p}`, { method: "POST" })).status));
  });
  expect(ways).toEqual([404, 404, 404, 404, 404]);
  expect(await page.evaluate(async () => Promise.all(["/activity?limit=2", "/world?x=1", "/activity?before=1"].map(async (p) => (await fetch(`/api/v1${p}`)).status)))).toEqual([200, 404, 404]);
  const token = readFileSync(join(data, "engine", "human.token"), "utf8");
  expect(await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...localStorage }))).not.toContain(token);
  errors.length = 0; // the blocked attempts above were reported, as they should be
});

test("trust needs the person, and comparing changes nothing", async () => {
  const project = join(mkdtempSync(join(tmpdir(), "infrarium-real-")), "small-project");
  cpSync(join(root, "..", "fixtures", "built-in"), project, { recursive: true });
  const tofu = (...a: string[]) => execFileSync("tofu", a, { cwd: project, encoding: "utf8" });
  tofu("init", "-no-color");
  tofu("apply", "-auto-approve", "-no-color");
  writeFileSync(join(project, "main.tf"), readFileSync(join(project, "main.tf"), "utf8").replace("one server", "two servers") + '\nresource "terraform_data" "new" {}\n');
  const before = contents(project);

  await adding(/^OpenTofu or Terraform code/);
  await answer(project, 0);
  await button("Choose a folder").click();
  await button("Add, read only").click();
  await expect(page.getByText("small-project / default: added.")).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: /\d elements/ }).click();
  await panel().getByRole("button", { name: /small-project/ }).click();
  const compare = button("I trust this project, compare");
  await compare.click();
  await expect(dialog().getByRole("alert")).toContainText("not trusted");
  await answer(project, 1);
  await compare.click();
  await expect(button("Compare with what exists")).toBeEnabled({ timeout: 30_000 });
  await expect(dialog()).not.toContainText("ComparedNever");
  await page.screenshot({ path: join(shots, "source.png") });
  await page.keyboard.press("Escape");
  await expect(dialog()).toHaveCount(0);
  await button("List").click();
  for (const state of ["does not exist yet", "differs from your code", "Exists as in your code"])
    await expect(page.locator("tbody tr", { hasText: state })).toHaveCount(1);
  await button("3D").click();
  expect(contents(project)).toEqual(before);
});

test("many places make one world, one level at a time", async () => {
  await mixed(data);
  await page.reload(); // it opens again where it was
  for (const name of ["AWS", "Azure · France Central", "Paris office", "Rented servers"]) await expect(spot(name)).toBeVisible();
  await still();
  await page.screenshot({ path: join(shots, "many-places.png") });

  await spot("Paris office").click();
  await expect(crumbs()).toContainText("Paris office");
  await expect(block("Firewall")).toBeVisible();
  await expect(page.locator(".tag.exit", { hasText: "to Rented servers" })).toBeVisible();
  await expect(block("Internet")).toHaveCount(0);
  await still();
  await page.screenshot({ path: join(shots, "one-place.png") });
  await page.reload();
  await expect(crumbs()).toContainText("Paris office");

  // Up again with the keyboard: first the choice, then the level.
  await block("Firewall").click();
  await expect(panel()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel()).toHaveCount(0);
  await expect(crumbs()).toContainText("Paris office");
  await page.keyboard.press("Escape");
  await expect(crumbs()).toHaveText("Everything");

  // The search reaches every level.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("back-office-db");
  await page.keyboard.press("Enter");
  await expect(panel().getByRole("heading").first()).toHaveText("back-office-db");
  await expect(crumbs()).toContainText("Azure · France Central");
  await expect(block("back-office-db")).toHaveAttribute("aria-pressed", "true");

  await button("Simple view").click();
  await page.getByRole("menuitem", { name: "Azure" }).click();
  await expect(page.getByText("Only Azure")).toBeVisible();
  await expect(spot("AWS")).toHaveCount(0);
  await button("List").click();
  await expect(page.getByText("Only Azure")).toBeVisible();
  await button("3D").click();
  // What the filter hides is still found, and the filter gives way.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Paris office");
  await page.keyboard.press("Enter");
  await expect(crumbs()).toContainText("Paris office");
  await expect(page.getByText("Only Azure")).toHaveCount(0);
  await page.getByRole("banner").getByRole("button", { name: /\d elements?/ }).click();
  await crumbs().getByRole("button", { name: "Everything" }).click();
  await button("Simple view").click();
  await page.getByRole("menuitem", { name: "Azure" }).click();
  await expect(spot("Azure")).toBeVisible();
  await button("Show everything").click();
  await expect(spot("AWS")).toBeVisible();
});

test("a change is seen now and after, with its cost, and refused", async () => {
  const bin = join(root, "out", "bin", process.platform === "win32" ? "infrarium.exe" : "infrarium");
  const use = (tool: string, args: object) => execFileSync(bin, ["--data-dir", join(data, "engine"), "call", tool, JSON.stringify(args)], { encoding: "utf8" });
  const web = /id (prj_[^,)]*aws_instance\.web\[0\])/.exec(use("world_search", { text: "web server 1" }))![1]!;
  use("change_propose", { title: "One bigger server", why: "Two small ones cost more to look after.", operations: [
    { do: "add", ref: "big", sort: "thing", type: "aws_instance", name: "Big server", parent: web.replace(/aws_instance.*/, "module.network.aws_vpc.main"), facts: [{ name: "Size", value: "t3.large" }] },
    { do: "remove", id: web }] });
  const now = page.getByRole("region", { name: "Right now" });
  await now.getByRole("button", { name: /One bigger server/ }).click();
  // It opens where it happens, at what it would give.
  await expect(crumbs()).toContainText("shop-production");
  await expect(block("Big server")).toContainText("≈ not created yet");
  await expect(block("Web server 1")).toContainText("≈ will be removed");
  await expect(panel()).toContainText(/≈ \+\$\d+ a month/);
  await expect(panel()).toContainText("Loses its link to");
  await expect(panel()).toContainText("It cannot carry it out yet.");
  await still();
  await page.screenshot({ path: join(shots, "change-after.png") });
  await button("Now", true).click();
  await expect(block("Big server")).toHaveCount(0);
  await expect(block("Web server 1")).not.toContainText("will be removed");
  await still();
  await page.screenshot({ path: join(shots, "change-now.png") });
  await button("After", true).click();
  await block("Web server 1").click(); // a thing opens over the change, which stays in the world
  await expect(panel()).toContainText("≈ $17 a month");
  await expect(block("Big server")).toBeVisible();
  await page.keyboard.press("Escape");
  await button("Refuse", true).click();
  await expect(panel()).toHaveCount(0);
  await expect(block("Big server")).toHaveCount(0);
  await expect(now).toContainText("Refused: One bigger server");

  // Creating by hand goes through the same view.
  await adding(/^Server /);
  await page.getByRole("textbox", { name: "Name" }).fill("Test server");
  await page.getByRole("textbox", { name: "Size" }).fill("t3.small");
  await page.screenshot({ path: join(shots, "create.png") });
  await button("See what will change").click();
  await expect(panel()).toContainText("Create Test server");
  await expect(panel()).toContainText("≈ +$17 a month");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: /^Changes/ }).click();
  await page.getByRole("main").getByRole("button", { name: /Create Test server/ }).click();
  await button("Refuse", true).click();
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: /^Changes/ }).click();
  await expect(page.getByText("Refused: Create Test server")).toBeVisible();

  // What the code of a compared project would do is a change too, worked out by the tool.
  await page.getByRole("main").getByRole("button", { name: /small-project/ }).first().click();
  await expect(page.getByText("Calculated by the tool")).toBeVisible();
  await expect(button("Refuse", true)).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("costs are shown in the world, and a person gives the price they pay", async () => {
  await crumbs().getByRole("button", { name: "Everything" }).click();
  await button("Simple view").click();
  await page.getByRole("menuitem", { name: "Cost" }).click();
  await expect(spot("AWS")).toContainText("≈ $");
  await expect(spot("Rented servers")).toContainText("price unknown");
  await still();
  await page.screenshot({ path: join(shots, "cost.png") });
  await spot("Rented servers").click();
  await block("Company website").click();
  await button("Give its price").click();
  await page.getByLabel("Price a month").fill("12,50");
  await button("Save").click();
  await expect(panel()).toContainText("€12.50 a month, your price");
  await expect(block("Company website")).toContainText("≈ €13");
  await page.keyboard.press("Escape");
  await button("Leave").click();
  await crumbs().getByRole("button", { name: "Everything" }).click();
});

test("a new version says so, and waits for the person", async () => {
  const ready = join(root, "next.ready");
  writeFileSync(ready, "");
  try {
    await page.reload();
    await expect(page.getByText("A new version is ready")).toBeVisible();
    await expect(button("Restart")).toBeVisible();
  } finally {
    rmSync(ready);
  }
  await page.reload();
  await expect(page.getByText("A new version is ready")).toHaveCount(0);
});

test("a person adds, files and links things by hand, and a server is only asked after the system's question", async () => {
  await adding();
  await button(/^Something else/).click();
  await button(/^Site /).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Lyon office");
  await button("Add to the map").click();
  await expect(page.getByText("Lyon office: added.")).toBeVisible();
  await expect(spot("Lyon office")).toBeVisible();
  await button(/^Servers by SSH/).click();
  await expect(page.getByRole("checkbox", { name: "lyon-server" })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "lyon-server" }).click();
  await choose(panel(), "Where", "Lyon office");
  await expect(crumbs()).toContainText("Lyon office"); // the world follows the choice
  await button("Add 1").click();
  await expect(page.getByText("lyon-server: added.")).toBeVisible();

  // It opens by itself.
  await expect(panel()).toContainText("Infrarium has never connected to it");
  await answer("", 0);
  await panel().getByRole("button", { name: "Connect and read what it is" }).click();
  await expect(panel().getByRole("button", { name: "Connect and read what it is" })).toBeEnabled();
  await expect(panel()).toContainText("Infrarium has never connected to it");
  await answer("", 1);
  await panel().getByRole("button", { name: "Connect and read what it is" }).click();
  await expect(panel().getByRole("alert")).toContainText("could not be reached"); // the address goes nowhere
  await panel().getByText("Technical details").click();
  await expect(panel()).toContainText("Added lyon-server");
  await page.screenshot({ path: join(shots, "server.png") });

  await panel().getByText("Rename, move or remove").click();
  await button("Link to something else").click();
  await panel().getByRole("textbox", { name: "Find the other end" }).fill("company website");
  await panel().getByRole("button", { name: /^Company website/ }).click();
  await expect(panel().locator(".line", { hasText: "Company website" })).toContainText("Connected to · Described in Infrarium");
  await panel().getByRole("button", { name: "Remove from Infrarium" }).click();
  await panel().getByRole("button", { name: "Remove it" }).click();
  await expect(block("lyon-server")).toHaveCount(0);

  // A thing is seen in its place while it is being named.
  await adding();
  await button(/^Something else/).click();
  await button(/^Storage /).click();
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Storage"); // a name to start from
  await page.getByRole("textbox", { name: "Name" }).fill("Backup box");
  await expect(block("Backup box")).toHaveClass(/new/);
  await still();
  await page.screenshot({ path: join(shots, "draw.png") });
  await block("Backup box").click(); // it is not a thing yet: the form stays
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Backup box");
  await page.getByRole("textbox", { name: "Name" }).focus();
  await page.keyboard.press("Escape"); // leaves the box, and keeps what was typed
  await expect(block("Backup box")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(block("Backup box")).toHaveCount(0);
});

test("an agent connects for real, asks, points at things, and loses its access", async () => {
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Agents" }).click();
  // The agent of Infrarium comes first. A program is an option, and no address, command or key is shown.
  await expect(page.getByRole("main").getByRole("button", { name: "Activate the agent" })).toBeVisible();
  await page.screenshot({ path: join(shots, "agents-none.png") });
  await button("Settings", true).click();
  await expect(button("Link", true)).toBeHidden(); // it is an option
  await advanced();
  await button("Link", true).click();
  const families = page.getByRole("radio");
  await expect(families).toHaveCount(5);
  for (const p of await families.all()) await expect(p).not.toBeChecked(); // nobody is chosen in advance
  await page.screenshot({ path: join(shots, "choose-ai.png") });
  await page.getByRole("radio", { name: "Codex and GPT (OpenAI)" }).click();
  await button("Use this AI").click();
  await expect(page.getByRole("radio", { name: "Claude Code" })).toHaveCount(0); // only the programs of that AI
  await page.getByRole("radio", { name: "Codex" }).click();
  await button("Give it an access").click();
  const settings = (await page.getByRole("group", { name: "Configuration" }).textContent())!;
  const [, url, key] = /url = "(http:\/\/127\.0\.0\.1:\d+\/mcp)"\n.*"Bearer (infrarium_\w+)"/.exec(settings)!;
  await page.getByText("If the program cannot use an address").click();
  const command = (await page.getByRole("group", { name: "Command" }).textContent())!;
  await page.getByText("If the program cannot use an address").click();
  expect(command).toMatch(/^codex mcp add infrarium "?--"? .*mcp agt_[0-9a-f]{16}$/);
  await button("Copy").click();
  await expect(button("Copied")).toBeVisible();
  await page.screenshot({ path: join(shots, "connect.png") });

  const id = /agt_[0-9a-f]{16}/.exec(command)![0];
  const bin = join(root, "out", "bin", process.platform === "win32" ? "infrarium.exe" : "infrarium");
  const use = (tool: string, args: object) => execFileSync(bin, ["--data-dir", join(data, "engine"), "--agent", id, "call", tool, JSON.stringify(args)], { encoding: "utf8" });
  // The usual way is an address and a key.
  const over = async (tool: string, args: object) => {
    const r = await fetch(url!, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }) });
    return { status: r.status, text: await r.text() };
  };
  const found = (await over("world_search", { text: "database" })).text;
  await expect(page.getByText("Codex made its first call.")).toBeVisible();
  await page.keyboard.press("Escape");
  const thing = /id (prj_[^,)]+)/.exec(found)![1]!;
  use("human_request", { text: "May I read the billing code?", about: [thing] });
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: /^Changes/ }).click();
  await page.screenshot({ path: join(shots, "changes.png") });
  // It is answered in the world, beside what it is about.
  await button(/May I read the billing code/).click();
  await expect(page.locator(".pin.num")).toHaveText("1");
  await page.getByLabel("Your answer").fill("Not this week.");
  await still();
  await page.screenshot({ path: join(shots, "question.png") });
  await button("Answer", true).click();
  await expect(panel()).toHaveCount(0);
  expect(use("human_answers", {})).toContain("Not this week.");

  // It points; the person decides to look.
  use("world_show", { ids: [thing], note: "Only the app reaches it." });
  const now = page.getByRole("region", { name: "Right now" });
  await expect(now).toContainText("Codex points at something.");
  await now.getByRole("button", { name: /Codex points at something/ }).click();
  await expect(panel()).toContainText("Only the app reaches it.");
  await expect(page.locator(".pin.num")).toBeVisible();
  await button("Put away").click();
  await expect(page.locator(".pin.num")).toHaveCount(0);
  await expect(now).not.toContainText("points at something.");

  // What it suggests waits for a yes.
  use("item_add", { suggest: true, items: [{ sort: "place", kind: "site", name: "Nice office" }] });
  await now.getByRole("button", { name: /1 suggestion to confirm/ }).click();
  await panel().getByRole("button", { name: /Nice office/ }).click();
  await button("No, remove it").click();
  await expect(now).not.toContainText("suggestion to confirm");

  // It builds at once, says so where it works, and the person undoes it all.
  use("item_add", { items: [
    { ref: "office", sort: "place", kind: "site", name: "Nantes office" },
    { ref: "nas", sort: "thing", kind: "storage", name: "Archive", parent: "office" },
    { sort: "thing", kind: "policy", name: "Entry filter", parent: "office" }] });
  await expect(spot("Nantes office")).toBeVisible();
  const office = /id (plc_\w+)/.exec(use("world_search", { text: "Nantes office" }))![1]!;
  use("work_say", { title: "Drawing the office", about: office });
  await expect(now).toContainText("Drawing the office");
  await expect(page.locator(".pin", { hasText: "Codex · Drawing the office" })).toBeVisible();
  await expect(crumbs()).toHaveText("Everything"); // the view never moves by itself
  await still();
  await page.screenshot({ path: join(shots, "agent-builds.png") });

  // Asking is for the agent of Infrarium: with a program only, it offers to activate it.
  await button("Ask the agent").click();
  await expect(panel().getByRole("button", { name: "Activate the agent" })).toBeVisible();
  await expect(panel().getByRole("textbox")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: /^Changes/ }).click();
  await button("Undo the 3").click();
  await expect(page.getByText("Undone").first()).toBeVisible();
  expect(use("world_search", { text: "Nantes office" })).not.toContain("plc_");

  // The page of the agents shows work, and the settings how it is connected.
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Agents" }).click();
  await expect(page.getByRole("region", { name: "Also linked, over MCP" })).toContainText("You talk to it in Codex");
  await expect(page.getByRole("region", { name: "In Infrarium" })).toHaveCount(0);
  await expect(button("Talk to it")).toHaveCount(0);
  await expect(page.getByRole("main")).not.toContainText(/mcp add|Bearer|127\.0\.0\.1/);
  await page.screenshot({ path: join(shots, "agents-program.png") });
  await button("Settings", true).click();
  await advanced();
  await expect(page.getByRole("region", { name: "Your program, over MCP (optional)" })).toContainText("Codex");
  await page.screenshot({ path: join(shots, "settings-ai.png") });
  await button("Manage Codex").click();
  await button("Take its access back").click();
  await button("Take it back").click();
  await expect(button("Manage Codex")).toHaveCount(0);
  expect(() => execFileSync(bin, ["--data-dir", join(data, "engine"), "--agent", id, "call", "world_overview"], { stdio: "pipe" })).toThrow(/no access/);
  expect((await over("world_overview", {})).status).toBe(401);
});

test("a built-in agent answers beside the world, with an AI and a key of one's own", async () => {
  const bin = join(root, "out", "bin", process.platform === "win32" ? "infrarium.exe" : "infrarium");
  const found = execFileSync(bin, ["--data-dir", join(data, "engine"), "call", "world_search", '{"text":"database"}'], { encoding: "utf8" });
  const database = /id (prj_[^,)]+)/.exec(found)![1]!;
  const ai = await standIn(KEY, () => `Your data is in the **database** [[${database}]]. This one is made up [[thg_0]].`);
  await page.getByRole("main").getByRole("button", { name: "Activate the agent" }).click();
  // The AI chosen for the program is the one of the agent inside too. The others are offered the same way.
  const names = ["Claude", "Codex", "DeepSeek", "Gemini", "Other"];
  expect(await page.getByRole("radio").allTextContents()).toEqual(names);
  await expect(page.getByRole("radio", { name: names[1]! })).toBeChecked();
  await expect(page.getByLabel("OpenAI key")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Model" })).toBeDisabled(); // nothing is known before the provider says it
  await page.screenshot({ path: join(shots, "own-ai.png") });
  await page.getByRole("radio", { name: "DeepSeek" }).click();
  await expect(page.getByLabel("DeepSeek key")).toBeVisible();
  await page.getByRole("radio", { name: "Other" }).click();
  await page.getByRole("textbox", { name: "Address" }).fill(ai.address);
  // The system asks before anything leaves, and no means no.
  await answer(folder, 0);
  await page.getByLabel("Key", { exact: true }).fill(KEY);
  await expect(button("Show the models")).toBeVisible();
  expect(ai.seen).toEqual([]);
  await answer(folder, 1);
  await button("Show the models").click();
  await choose(dialog(), "Model", "small-1");
  await expect(button("Activate the agent").last()).toBeEnabled();
  // This computer has no key store in a test, so the key is in a variable. The list is read again with it.
  await dialog().getByText("Advanced").click();
  await dialog().getByLabel("Key in an environment variable").fill("TEST_AI_KEY");
  await dialog().getByLabel("Its name", { exact: true }).fill("Helper");
  await choose(dialog(), "Model", "small-1");
  await dialog().getByRole("button", { name: "Activate the agent" }).click();
  await expect(page.getByText("Helper is ready.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Artificial intelligence" })).toContainText("Helpersmall-1");
  await page.screenshot({ path: join(shots, "settings-agent.png") });
  // There is no limit until the person asks for one.
  await button("Change Helper").click();
  await dialog().getByText("Advanced").click();
  await expect(dialog()).toContainText("0 tokens used this month.");
  await expect(dialog().getByRole("spinbutton")).toHaveValue("");
  await dialog().getByRole("spinbutton").fill("4000");
  await button("Save").click();
  await expect(dialog()).toContainText("0 of 4,000 tokens used this month.");
  await page.keyboard.press("Escape");

  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "World" }).click();
  await crumbs().getByRole("button", { name: "Everything" }).click();
  await button("Ask the agent").click();
  const talk = page.getByRole("region", { name: "Ask the agent" });
  const ask = async (q: string) => {
    await talk.getByRole("textbox").fill(q);
    await talk.getByRole("button", { name: "Send" }).click();
  };
  await ask("Where is my data?");
  await expect(talk.getByRole("log")).toContainText("Your data is in the database1. This one is made up (not in your world).");
  await expect(talk.getByRole("combobox", { name: "Model" })).toHaveText("small-1");
  await expect(talk).toContainText("Answered by small-1-exact"); // what the provider says it used
  await expect(talk).toContainText("2,400 of 4,000 tokens used this month.");
  await expect(page.locator(".pin.num")).toHaveText("1"); // on the place that holds it, from up here
  await still();
  await page.screenshot({ path: join(shots, "asked.png") });
  await talk.getByRole("button", { name: /^1: / }).click();
  await expect(panel()).toContainText("It keeps and finds information.");
  await expect(page.locator(".pin.num")).toHaveText("1");
  await panel().getByRole("button", { name: "Back" }).click();
  await talk.getByRole("button", { name: "Close" }).click();
  await block("Database").click();
  await button("Ask about this").click();
  await expect(talk).toContainText("About Database");
  await ask("And the backups?");
  await expect(talk).toContainText("4,800 of 4,000");
  // Another model is one click away, and starts a new conversation.
  await choose(talk, "Model", "big-1");
  await expect(talk.getByRole("combobox", { name: "Model" })).toHaveText("big-1");
  await expect(talk.getByRole("log")).toHaveCount(0);
  await ask("More?");
  await expect(talk).toContainText("This agent used all it may use this month.");
  ai.close();
  expect(ai.seen.join()).toContain("the place shop-production");
  expect(ai.seen.join()).toContain("has selected Database");
  // The key is only where the person put it.
  expect(JSON.stringify(contents(join(data, "engine"))) + (await page.content()) + ai.seen.join()).not.toContain(KEY);

  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Agents" }).click();
  await expect(page.getByRole("region", { name: "In Infrarium" })).toContainText("Model big-1");
  await expect(button("Talk to it")).toBeVisible();
  await page.screenshot({ path: join(shots, "agents-inside.png") });
  await button("Settings", true).click();
  await button("Change Helper").click();
  await button("Take its access back").click();
  await button("Take it back").click();
  await expect(button("Change Helper")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "World" }).click();
  await crumbs().getByRole("button", { name: "Everything" }).click();
});

test("a folder of many projects is explained, and several are added at once", async () => {
  const many = join(mkdtempSync(join(tmpdir(), "infrarium-many-")), "guides");
  for (const [dir, code] of Object.entries({ "one/web": 'resource "null_resource" "fake" {}\n', "two/web": 'resource "null_resource" "other" {}\n', empty: 'module "far" {\n  source = "example/far/any"\n}\n', broken: 'resource "a" "b" {\n' })) {
    mkdirSync(join(many, dir), { recursive: true });
    writeFileSync(join(many, dir, "main.tf"), code);
  }
  const before = contents(many);
  await answer(many, 0);
  await adding(/^OpenTofu or Terraform code/);
  await button("Choose a folder").click();
  await expect(page.getByText("This folder holds 4 separate projects or environments")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "broken" })).toBeDisabled();
  await button("Choose them all").click();
  await expect(page.getByText(/^Where it says 0 resources/)).toBeVisible();
  await page.screenshot({ path: join(shots, "many-projects.png") });
  await page.getByRole("checkbox", { name: "empty" }).click();
  await button("Add 2, read only").click();
  await expect(page.getByText("2 projects: added.")).toBeVisible();
  // What only helps the code never takes the name of its provider.
  await expect(page.locator(".tag.place", { hasText: /null/i })).toHaveCount(0);
  expect(contents(many)).toEqual(before);
  await button("Settings").click();
  for (const name of ["guides / one/web", "guides / two/web"]) await expect(page.getByRole("main").getByRole("button", { name })).toBeVisible();
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "World" }).click();
});

test("a broken file is explained before it is added", async () => {
  const broken = mkdtempSync(join(tmpdir(), "infrarium-broken-"));
  writeFileSync(join(broken, "main.tf"), 'resource "a" "b" {\n');
  await answer(broken, 0);
  await adding(/^OpenTofu or Terraform code/);
  await button("Choose a folder").click();
  await expect(panel().getByRole("alert")).toContainText("main.tf");
  await expect(button("Add, read only")).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("the view can always be found again", async () => {
  const at = async () => (await spot("Paris office").boundingBox())!;
  await button("See it all").click();
  await still();
  const before = await at();
  await button("Turn left").click();
  await still();
  expect(Math.round((await at()).x)).not.toBe(Math.round(before.x));
  await button("See it all").click();
  await expect.poll(async () => Math.round((await at()).x)).toBe(Math.round(before.x));
});

test("an account is read with an access of this computer, and says when a key is root", async () => {
  test.skip(process.platform === "win32", "the stand-in is a shell script");
  await adding(/^AWS and Cloudflare accounts/);
  await panel().getByRole("checkbox", { name: "default" }).click();
  await panel().getByRole("combobox", { name: "Space of “default”" }).fill("Personal");
  await panel().getByRole("checkbox", { name: "company" }).click();
  await still();
  await page.screenshot({ path: join(shots, "accounts.png") });
  await button("Connect these 2 accesses").click();
  await expect(panel().getByRole("alert")).toContainText("company", { timeout: 30_000 });
  await expect(panel().getByText("aws login --profile company")).toBeVisible();
  expect(errors.pop()).toContain("422"); // the page notes the refusal that is shown
  await expect(panel().getByText("Connected", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("navigation", { name: "Places" }).getByText("Personal")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("render-1");
  await page.keyboard.press("Enter");
  await expect(panel()).toContainText("AWS / 222222222222".split(" / ")[1]!);
  await still();
  await page.screenshot({ path: join(shots, "account-server.png") });
  await button("Settings").click();
  await page.getByRole("main").getByRole("button", { name: /222222222222/ }).click();
  await expect(dialog()).toContainText("root key");
  await expect(dialog().getByRole("button", { name: /compare/i })).toHaveCount(0);
  await page.screenshot({ path: join(shots, "account.png") });
  await button("Read again").click();
  await expect(dialog().getByText("Resources read")).toBeVisible();
  // The engine's own tests write real code. Here only its answers are played, to see what the person sees.
  await page.evaluate(() => {
    const real = window.fetch, at = "2026-12-28T00:00:00Z", none = { files: [], things: [], left: [], untold: [], writtenAt: at };
    let posts = 0;
    window.fetch = (input, init) => {
      if (!/\/projects\/[^/]+\/code$/.test(String(input))) return real(input, init);
      if (init?.method !== "POST") return Promise.resolve(Response.json(none));
      if (!posts++) return Promise.resolve(Response.json({ code: "tofu_missing", message: "OpenTofu is missing." }, { status: 422 }));
      return Promise.resolve(Response.json({ ...none, files: [{ name: "main.tf", text: 'resource "aws_instance" "render" {}' }], things: ["a", "b"], left: [{ id: "c", name: "queue", why: "its code would change something" }] }));
    };
    Object.assign(window, { realFetch: real });
  });
  await dialog().getByRole("button", { name: "Put in code" }).click();
  await expect(panel().getByRole("alert")).toContainText("OpenTofu is missing");
  await expect(panel()).toContainText("OpenTofu.Tofu");
  await button("Write it again").click();
  await expect(panel()).toContainText("Nothing real changes.");
  await panel().getByText("1 thing stays seen only").click();
  await expect(panel()).toContainText("queue");
  await panel().getByText("See the code").click();
  await expect(panel()).toContainText("aws_instance");
  await expect(button("Keep this code")).toBeEnabled();
  await page.screenshot({ path: join(shots, "code.png") });
  await page.evaluate(() => { window.fetch = (window as unknown as { realFetch: typeof fetch }).realFetch; });
  await page.keyboard.press("Escape");
  await page.getByLabel("Where you are").getByRole("button", { name: "Everything" }).click();
});

test("settings change the language and the theme, and a source can be forgotten without touching it", async () => {
  await button("Settings").click();
  await button("Français").click();
  await expect(page.getByRole("heading", { name: "Réglages" })).toBeVisible();
  await button("Sombre").click();
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("dark");
  await page.screenshot({ path: join(shots, "settings.png") });
  await page.getByRole("main").getByRole("button", { name: /small-project/ }).click();
  await button("Retirer d’Infrarium").click();
  await button("Retirer", true).click();
  await expect(page.getByRole("main").getByRole("button", { name: /small-project/ })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Monde" }).click();
  await expect(spot("Paris office")).toBeVisible();
  await expect(spot("Seulement dans le code")).toBeVisible();
  await still();
  await page.screenshot({ path: join(shots, "dark.png") });
  await button("Réglages").click();
  await button("Comme le système").click();
  await button("English").click();
});

test("nothing went wrong on the way", () => expect(errors).toEqual([]));
