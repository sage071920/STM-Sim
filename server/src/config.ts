// Optional project settings from stm-sim.config.json.
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { PROJECT_ROOT } from './paths.ts';

const CONFIG_FILE = path.join(PROJECT_ROOT, 'stm-sim.config.json');

const configSchema = z.object({
  /** Folder with the school's PlatformIO libraries (the `lib` folder of a school project). */
  schoolLibraries: z.string().optional(),
});

export interface Config {
  readonly schoolLibraries: string | null;
}

function expandHome(file: string): string {
  return file === '~' || file.startsWith('~/') ? path.join(os.homedir(), file.slice(1)) : file;
}

export async function loadConfig(): Promise<Config> {
  const fromEnv = process.env.STM_SIM_SCHOOL_LIBS;
  if (fromEnv) {
    return { schoolLibraries: path.resolve(expandHome(fromEnv)) };
  }
  let text: string;
  try {
    text = await readFile(CONFIG_FILE, 'utf8');
  } catch {
    return { schoolLibraries: null };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('stm-sim.config.json ist kein gültiges JSON.');
  }
  const parsed = configSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error('stm-sim.config.json: "schoolLibraries" muss ein Pfad (Text) sein.');
  }
  const libraries = parsed.data.schoolLibraries;
  return { schoolLibraries: libraries ? path.resolve(PROJECT_ROOT, expandHome(libraries)) : null };
}
