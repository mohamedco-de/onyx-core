import { buildCommands } from '../src/core/commands/index';

type Opt = { name: string; description?: string; type?: number; options?: Opt[]; choices?: Array<{ name: string }> };
type Cmd = { name: string; description: string; options?: Opt[] };

const problems: string[] = [];

function walkOptions(prefix: string, options: Opt[] | undefined, depth = 0): void {
  if (!options) return;
  if (options.length > 25) problems.push(`${prefix}: ${options.length} options (max 25)`);
  for (const option of options) {
    if (option.description && option.description.length > 100) {
      problems.push(`${prefix}/${option.name}: description ${option.description.length} chars (max 100)`);
    }
    if (option.choices && option.choices.length > 25) problems.push(`${prefix}/${option.name}: ${option.choices.length} choices`);
    walkOptions(`${prefix}/${option.name}`, option.options, depth + 1);
  }
}

for (const lang of ['en', 'ar'] as const) {
  const commands = buildCommands(lang) as unknown as Cmd[];
  if (commands.length > 100) problems.push(`${lang}: ${commands.length} top-level commands`);
  for (const command of commands) {
    if (command.description.length > 100) {
      problems.push(`${lang} /${command.name}: description ${command.description.length} chars (max 100)`);
    }
    walkOptions(`${lang} /${command.name}`, command.options);
  }
  console.log(`${lang}: ${commands.length} commands`);
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.log(` - ${problem}`);
  process.exit(1);
}
console.log('all command payloads valid');
