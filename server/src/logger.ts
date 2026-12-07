// Terminal output of the server. Lines starting with "[build]" are also what the VS Code
// problem matcher in .vscode/tasks.json listens for.

function write(stream: NodeJS.WriteStream, text: string): void {
  stream.write(text.endsWith('\n') ? text : `${text}\n`);
}

export const log = {
  info(text: string): void {
    write(process.stdout, text);
  },
  error(text: string): void {
    write(process.stderr, text);
  },
};

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
