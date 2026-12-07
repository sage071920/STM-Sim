// Builds the simulator core once before any test compiles a sketch.
import { checkCompiler, ensureCoreLibrary } from '../server/src/toolchain.ts';

export default async function setup(): Promise<void> {
  await checkCompiler();
  await ensureCoreLibrary();
}
