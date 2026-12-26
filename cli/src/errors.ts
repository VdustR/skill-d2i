export function fatal(error: string, code: string): never {
  process.stderr.write(JSON.stringify({ success: false, error, code }) + "\n");
  process.exit(1);
}
