const { existsSync, realpathSync, statSync, readFileSync } = require("node:fs");
const { mkdir, writeFile } = require("node:fs/promises");
const { basename, dirname, join, resolve, relative, sep, isAbsolute } = require("node:path");
const { files, resolveCatalog, splitAddress } = require("@lonyi/lloom-preview");

const canonicalPath = path => realpathSync.native(path);

function find(root, file) {
  for (let dir = root;; dir = dirname(dir)) {
    if (existsSync(join(dir, file))) return join(dir, file);
    if (dir === dirname(dir)) return;
  }
}

function json(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(file + ": " + error.message); }
}

function inside(root, path) {
  const delta = relative(root, path);
  return !(delta === ".." || delta.startsWith(".." + sep) || isAbsolute(delta));
}

function designPath(path) {
  if (typeof path !== "string" || !path.endsWith(".lloom") || /[\\:#?%\0]/.test(path) ||
      path.split("/").some(part => !part || part === "." || part === ".."))
    throw new Error("Expected a design-root relative .lloom path: " + path);
  return path;
}

function canonicalAddress(address) {
  const [path, region] = splitAddress(address);
  return designPath(path.replace(/^\.\//, "")) + "#" + region;
}

async function packDesign({ root = ".", output } = {}) {
  root = canonicalPath(root);
  const dest = resolve(output ?? join(root, "lloom.catalog.json"));
  if (!dest.endsWith(".json")) throw new Error("Expected a .json output path.");
  const paths = files(root, name => name.endsWith(".lloom")).map(file => designPath(relative(root, file).split(sep).join("/")));
  if (!paths.length) throw new Error("No .lloom files found under " + root);
  await mkdir(dirname(dest), { recursive: true });
  const directory = canonicalPath(dirname(dest));
  const catalog = { version: 1, root: relative(directory, root).split(sep).join("/") || ".", files: paths };
  await writeFile(dest, JSON.stringify(catalog, null, 2) + "\n");
  return dest;
}

async function designLocation(name, cwd) {
  if (typeof name !== "string" || !name) throw new Error("Invalid design root.");
  if (name.startsWith(".") || isAbsolute(name)) {
    const root = canonicalPath(resolve(cwd, name));
    if (!statSync(root).isDirectory()) throw new Error("Expected design directory: " + name);
    return { root };
  }
  if (!/^(?:@[\w.-]+\/)?[\w-][\w.-]*$/.test(name)) throw new Error("Expected ./directory or design package name.");
  const catalogPath = await resolveCatalog(name, cwd);
  const catalog = json(catalogPath);
  if (catalog.version !== 1 || !Array.isArray(catalog.files) || !catalog.files.length ||
      new Set(catalog.files).size !== catalog.files.length) throw new Error("Invalid design catalog " + catalogPath);
  const root = canonicalPath(resolve(dirname(catalogPath), catalog.root ?? "."));
  const pkg = find(dirname(catalogPath), "package.json");
  if (!pkg || !inside(dirname(pkg), root)) throw new Error("Catalog outside design package.");
  const designFiles = catalog.files.map(path => {
    const file = canonicalPath(resolve(root, designPath(path)));
    if (!inside(root, file)) throw new Error("Design file outside catalog root.");
    return file;
  });
  return { root, designFiles };
}

function runnerConfig(value, cwd) {
  const config = typeof value === "string" ? { id: value } : value;
  if (!config || typeof config !== "object" || (config.id !== undefined) === (config.command !== undefined))
    throw new Error("Expected one runner id or command in lloom.package.json.");
  const { id, options = {} } = config;
  let args = config.args ?? [];
  if (!options || typeof options !== "object" || Array.isArray(options) ||
      !Array.isArray(args) || args.some(arg => typeof arg !== "string"))
    throw new Error("Expected runner options object and array of string args.");
  let command = config.command;
  let nodePath;
  if (id !== undefined) {
    if (typeof id !== "string" || !/^[a-zA-Z0-9][\w.-]*$/.test(id)) throw new Error("Invalid runner id.");
    const binName = "lloom-preview-" + id;
    const shim = find(cwd, join("node_modules", ".bin", binName + (process.platform === "win32" ? ".cmd" : ""))) ??
      find(cwd, join("node_modules", ".bin", binName));
    if (shim) nodePath = join(dirname(dirname(shim)), ".pnpm", "node_modules");
    const packageManifest = find(cwd, join("node_modules", "@lonyi", "lloom-" + id, "package.json"));
    if (packageManifest) {
      const packageData = json(packageManifest);
      const bin = typeof packageData.bin === "string" ? packageData.bin : packageData.bin?.[binName];
      if (typeof bin === "string" && bin) {
        command = process.execPath;
        args = [canonicalPath(resolve(dirname(packageManifest), bin)), ...args];
      }
    }
    if (!command) {
      command = shim ?? binName;
    }
  } else if (typeof command !== "string" || !command.trim()) throw new Error("Invalid runner command.");
  else if (command.includes("/") || command.includes("\\")) command = resolve(cwd, command);
  return { id, command, args, options, nodePath };
}

async function project(settings) {
  const start = canonicalPath(settings.package ?? ".");
  const config = find(start, "lloom.package.json");
  if (!config) {
    const design = find(start, "lloom.design.json");
    if (settings.package || (!settings.root && !design))
      throw new Error("No lloom.package.json found from " + start + ". Select an implementation with --package.");
    return designLocation(resolve(settings.root ?? dirname(design)), start);
  }
  const cwd = dirname(config);
  const value = json(config);
  if (value.version !== undefined && value.version !== 1) throw new Error("Unsupported lloom.package.json version.");
  const name = value.name ?? basename(cwd);
  if (typeof name !== "string" || !name.trim()) throw new Error("Invalid package name.");
  const location = await designLocation(settings.root ? resolve(settings.root) : value.design ?? ".", cwd);
  return { ...location, name, cwd, runner: runnerConfig(value.runner, cwd) };
}

module.exports = { project, packDesign, canonicalAddress, inside };
