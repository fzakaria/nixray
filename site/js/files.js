const STORE = "/nix/store/";
const REFERENCE = /\/nix\/store\/([0-9a-df-np-sv-z]{32})-[A-Za-z0-9+._?=-]+/g;

export function recoverFiles(report, index, hosts) {
  const hashes = new Set([...report.observations.values()].map((p) => p.hash));
  const results = new Map();
  for (const { hash, name } of report.observations.values()) {
    // Hostnames have a separate compact index. The recipe appends one newline.
    const file = hosts[hash]
      ? { path: STORE + hash + "-etc-hostname", contents: hosts[hash] + "\n" }
      : index[hash];
    if (!file || results.has(hash)) {
      continue;
    }
    if (name && file.path.split("/")[3] !== hash + "-" + name) {
      continue;
    }

    // Recover direct textual references only when the referenced digest was supplied.
    const links = new Set();
    for (const [path, target] of file.contents.matchAll(REFERENCE)) {
      if (target !== hash && hashes.has(target)) {
        links.add(path);
      }
    }
    results.set(hash, { ...file, references: [...links].sort() });
  }
  return [...results.values()].sort((a, b) =>
    a.path.split("/").pop().localeCompare(b.path.split("/").pop()),
  );
}

// POSIX ustar uses octal fields and pads each file to a whole record.
// Archive regular files under nix/store/ with read-only permissions.
const RECORD = 512;
const NAME_SIZE = 100;
const PREFIX_SIZE = 155;
const CHECKSUM_START = 148;
const CHECKSUM_LENGTH = 8;
const encode = (text) => new TextEncoder().encode(text);

function header(path, size) {
  if (
    !path.startsWith(STORE) ||
    path.split("/").includes("..") ||
    /[^a-zA-Z0-9_+?=./@\\:-]/.test(path)
  ) {
    throw new Error("Invalid archive path");
  }
  const bytes = new Uint8Array(RECORD);
  const field = (offset, text) => bytes.set(encode(text), offset);
  const octal = (n, width) => n.toString(8).padStart(width, "0");
  const split = path.length <= NAME_SIZE + 1 ? 0 : path.lastIndexOf("/");
  const prefix = path.slice(1, split);
  const name = path.slice(split + 1);
  if (prefix.length > PREFIX_SIZE || name.length > NAME_SIZE) {
    throw new Error("Archive path too long");
  }
  field(0, name);
  field(100, "0000444");
  field(108, "0000000");
  field(116, "0000000");
  field(124, octal(size, 11));
  field(136, "00000000000");
  field(CHECKSUM_START, " ".repeat(CHECKSUM_LENGTH));
  field(156, "0");
  field(257, "ustar\x0000");
  field(345, prefix);
  const sum = bytes.reduce((a, b) => a + b, 0);
  field(CHECKSUM_START, octal(sum, 6) + "\0 ");
  return bytes;
}

export function archive(files) {
  const parts = [];
  for (const file of files) {
    const data = encode(file.contents);
    const padding = (RECORD - (data.length % RECORD)) % RECORD;
    parts.push(header(file.path, data.length), data, new Uint8Array(padding));
  }
  parts.push(new Uint8Array(2 * RECORD));
  return new Blob(parts, { type: "application/x-tar" });
}
