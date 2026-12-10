import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import type { Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { parseStudy, studyDigest } from "../../shared/balance-study.ts";
import type { Study } from "../../shared/balance-study.ts";
import { demoStudy } from "./study-adapters.ts";

export const MAX_STUDY_BYTES = 8 * 1024 * 1024;

const MAX_STORED_STUDY_BYTES = 16 * 1024 * 1024;
const DATA_DIR_NAME = ".playtestforge-data";
const STUDIES_DIR_NAME = "studies";
const HOLDOUTS_DIR_NAME = "holdouts";
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const CLAIM_FILE_RE = /^range-(\d+)\.json$/;
const HOLDOUT_BASE_SEED = 30001;
const HOLDOUT_STRIDE = 200;
const MAX_LOCK_RETRIES = 40;
const MAX_CLAIM_ATTEMPTS = 256;
const O_NOFOLLOW = typeof constants.O_NOFOLLOW === "number" ? constants.O_NOFOLLOW : 0;

type DemoKey = "harbor-guild" | "trial-race" | "arena-duel";

export class StudyStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudyStoreError";
  }
}

function isDemoKey(key: string): key is DemoKey {
  return key === "harbor-guild" || key === "trial-race" || key === "arena-duel";
}

function getErrnoCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function ensureSafeDir(baseDir: string, segments: readonly string[]): Promise<string> {
  let current = baseDir;
  for (const seg of segments) {
    current = path.join(current, seg);
    try {
      await fs.mkdir(current, { mode: 0o700 });
    } catch (err) {
      if (getErrnoCode(err) !== "EEXIST") {
        throw err;
      }
    }
    const st = await fs.lstat(current);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new StudyStoreError(`Store directory path must not be a link: ${seg}`);
    }
  }
  return current;
}

async function verifyExistingSafeDir(baseDir: string, segments: readonly string[]): Promise<string> {
  let current = baseDir;
  for (const seg of segments) {
    current = path.join(current, seg);
    let st: Stats;
    try {
      st = await fs.lstat(current);
    } catch (err) {
      if (getErrnoCode(err) === "ENOENT") {
        throw new StudyStoreError("Study not found");
      }
      throw err;
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new StudyStoreError("Study store directory must not be a link");
    }
  }
  return current;
}

async function readBoundedUtf8(fh: FileHandle, maxBytes: number): Promise<string> {
  const st = await fh.stat();
  if (!st.isFile()) {
    throw new StudyStoreError("Study file must be a regular file");
  }
  if (st.size > maxBytes) {
    throw new StudyStoreError(`Study file exceeds maximum allowed size of ${maxBytes} bytes`);
  }

  const chunks: Buffer[] = [];
  let total = 0;
  const buf = Buffer.allocUnsafe(64 * 1024);

  while (true) {
    const { bytesRead } = await fh.read(buf, 0, buf.length, null);
    if (bytesRead === 0) {
      break;
    }
    total += bytesRead;
    if (total > maxBytes) {
      throw new StudyStoreError(`Study file exceeds maximum allowed size of ${maxBytes} bytes`);
    }
    chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
  }

  return Buffer.concat(chunks, total).toString("utf8");
}

async function readAndVerifyStudyFile(targetPath: string, expectedDigest: string): Promise<Study> {
  let lst: Stats;
  try {
    lst = await fs.lstat(targetPath);
  } catch (err) {
    if (getErrnoCode(err) === "ENOENT") {
      throw new StudyStoreError("Study not found");
    }
    throw err;
  }

  if (lst.isSymbolicLink() || lst.nlink !== 1) {
    throw new StudyStoreError("Study file must not be a link");
  }
  if (!lst.isFile()) {
    throw new StudyStoreError("Study file must be a regular file");
  }

  let fh: FileHandle;
  try {
    fh = await fs.open(targetPath, constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    const code = getErrnoCode(err);
    if (code === "ELOOP") {
      throw new StudyStoreError("Study file must not be a link");
    }
    if (code === "ENOENT") {
      throw new StudyStoreError("Study not found");
    }
    throw err;
  }

  let text: string;
  try {
    const fst = await fh.stat();
    if (!fst.isFile()) {
      throw new StudyStoreError("Study file must be a regular file");
    }
    if (fst.nlink !== 1 || fst.ino !== lst.ino || fst.dev !== lst.dev) {
      throw new StudyStoreError("Study file must not be a link");
    }
    text = await readBoundedUtf8(fh, MAX_STORED_STUDY_BYTES);
  } finally {
    await fh.close().catch(() => {});
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new StudyStoreError("Stored study file is not valid JSON");
  }

  let study: Study;
  try {
    study = parseStudy(parsed);
  } catch {
    throw new StudyStoreError("Stored study file failed validation");
  }

  const actualDigest = studyDigest(study);
  if (actualDigest !== expectedDigest) {
    throw new StudyStoreError("Study digest mismatch");
  }

  return study;
}

async function verifyExistingStudyFile(targetPath: string, expectedDigest: string): Promise<void> {
  const maxAttempts = 10;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await readAndVerifyStudyFile(targetPath, expectedDigest);
      return;
    } catch (err) {
      const retryable =
        err instanceof StudyStoreError &&
        err.message === "Stored study file is not valid JSON";
      if (!retryable || attempt + 1 >= maxAttempts) {
        throw err;
      }
      await sleep(15);
    }
  }
}

async function tryCreateExclusiveFile(filePath: string, content: Buffer | string): Promise<boolean> {
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | O_NOFOLLOW;
  let fh: FileHandle;
  try {
    fh = await fs.open(filePath, flags, 0o600);
  } catch (err) {
    if (getErrnoCode(err) === "EEXIST") {
      return false;
    }
    throw err;
  }

  let closed = false;
  try {
    if (typeof content === "string") {
      await fh.writeFile(content, "utf8");
    } else {
      await fh.writeFile(content);
    }
    await fh.chmod(0o600);
    await fh.sync();
    await fh.close();
    closed = true;
    return true;
  } catch (err) {
    if (!closed) {
      await fh.close().catch(() => {});
    }
    await fs.unlink(filePath).catch(() => {});
    throw err;
  }
}

function holdoutScopeDigest(gameId: string, rulesVersion: string): string {
  return createHash("sha256")
    .update(JSON.stringify([gameId, rulesVersion]))
    .digest("hex");
}

function collectBlockedSlots(study: Study): Set<number> {
  const blocked = new Set<number>();
  for (const row of study.data.rows) {
    if (
      typeof row.seed === "number" &&
      Number.isFinite(row.seed) &&
      row.seed >= HOLDOUT_BASE_SEED
    ) {
      const slot = Math.floor((row.seed - HOLDOUT_BASE_SEED) / HOLDOUT_STRIDE);
      blocked.add(slot);
    }
  }
  return blocked;
}

async function collectReservedSlots(scopeDir: string): Promise<Set<number>> {
  const reserved = new Set<number>();
  const entries = await fs.readdir(scopeDir);
  for (const name of entries) {
    const match = CLAIM_FILE_RE.exec(name);
    if (!match) {
      continue;
    }
    const rawSeed = match[1];
    if (rawSeed === undefined) {
      continue;
    }
    const startSeed = Number(rawSeed);
    if (
      Number.isSafeInteger(startSeed) &&
      startSeed >= HOLDOUT_BASE_SEED &&
      (startSeed - HOLDOUT_BASE_SEED) % HOLDOUT_STRIDE === 0
    ) {
      reserved.add((startSeed - HOLDOUT_BASE_SEED) / HOLDOUT_STRIDE);
    }
  }
  return reserved;
}

async function acquireExclusiveLockDir(lockDir: string): Promise<void> {
  for (let attempt = 0; attempt < MAX_LOCK_RETRIES; attempt++) {
    try {
      await fs.mkdir(lockDir, { mode: 0o700 });
      return;
    } catch (err) {
      if (getErrnoCode(err) !== "EEXIST") {
        throw err;
      }
      if (attempt + 1 < MAX_LOCK_RETRIES) {
        const baseDelayMs = Math.min(40, 10 + attempt);
        const jitterMs = Math.floor(Math.random() * 10);
        await sleep(baseDelayMs + jitterMs);
      }
    }
  }
  throw new StudyStoreError("Failed to acquire holdout lock after bounded retries");
}

export async function loadStudy(key: string): Promise<Study> {
  if (typeof key !== "string") {
    throw new StudyStoreError("Invalid study key");
  }
  if (isDemoKey(key)) {
    return demoStudy(key);
  }
  if (!SHA256_HEX_RE.test(key)) {
    throw new StudyStoreError(
      "Invalid study key: expected a demo key or 64 lowercase hex characters",
    );
  }

  const studiesDir = await verifyExistingSafeDir(process.cwd(), [
    DATA_DIR_NAME,
    STUDIES_DIR_NAME,
  ]);
  const targetPath = path.join(studiesDir, `${key}.json`);
  if (path.dirname(targetPath) !== studiesDir) {
    throw new StudyStoreError("Invalid study path");
  }

  return await readAndVerifyStudyFile(targetPath, key);
}

export async function importStudy(raw: unknown): Promise<string> {
  const study = parseStudy(raw);
  const digest = studyDigest(study);
  if (!SHA256_HEX_RE.test(digest)) {
    throw new StudyStoreError(
      "Computed study digest is not a valid 64-character lowercase hex SHA-256",
    );
  }

  const payload = Buffer.from(JSON.stringify(study), "utf8");
  if (payload.byteLength > MAX_STORED_STUDY_BYTES) {
    throw new StudyStoreError(
      `Serialized study exceeds maximum allowed size of ${MAX_STORED_STUDY_BYTES} bytes`,
    );
  }

  const studiesDir = await ensureSafeDir(process.cwd(), [DATA_DIR_NAME, STUDIES_DIR_NAME]);
  const targetPath = path.join(studiesDir, `${digest}.json`);
  if (path.dirname(targetPath) !== studiesDir) {
    throw new StudyStoreError("Invalid study storage path");
  }

  const created = await tryCreateExclusiveFile(targetPath, payload);
  if (!created) {
    await verifyExistingStudyFile(targetPath, digest);
  }

  return digest;
}

export async function reserveHoldout(study: Study): Promise<number> {
  const validStudy = parseStudy(study);
  if (validStudy.data.source !== "simulated") {
    throw new StudyStoreError("Cannot reserve holdout seeds for observed studies");
  }

  const scopeDigest = holdoutScopeDigest(
    validStudy.profile.gameId,
    validStudy.profile.rulesVersion,
  );
  const digest = studyDigest(validStudy);
  const blockedSlots = collectBlockedSlots(validStudy);

  const holdoutsDir = await ensureSafeDir(process.cwd(), [DATA_DIR_NAME, HOLDOUTS_DIR_NAME]);
  const scopeDir = await ensureSafeDir(holdoutsDir, [scopeDigest]);
  const lockDir = path.join(holdoutsDir, `${scopeDigest}.lock`);

  await acquireExclusiveLockDir(lockDir);
  try {
    const reservedSlots = await collectReservedSlots(scopeDir);
    let slot = 0;

    for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt++) {
      while (blockedSlots.has(slot) || reservedSlots.has(slot)) {
        slot += 1;
      }

      const startSeed = HOLDOUT_BASE_SEED + HOLDOUT_STRIDE * slot;
      const endSeed = startSeed + HOLDOUT_STRIDE - 1;
      if (!Number.isSafeInteger(endSeed)) {
        throw new StudyStoreError("Holdout seed range overflow");
      }

      const claimPath = path.join(scopeDir, `range-${startSeed}.json`);
      const claimRecord = JSON.stringify({
        scopeDigest,
        studyDigest: digest,
        slot,
        startSeed,
        endSeed,
        reservedAt: new Date().toISOString(),
      });

      const claimed = await tryCreateExclusiveFile(claimPath, claimRecord);
      if (claimed) {
        return startSeed;
      }

      reservedSlots.add(slot);
      slot += 1;
    }

    throw new StudyStoreError("Failed to claim a holdout range after bounded retries");
  } finally {
    await fs.rmdir(lockDir).catch(() => {});
  }
}
