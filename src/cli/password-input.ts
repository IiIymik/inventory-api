import { stdin, stdout } from 'node:process';

/** The person pressed Ctrl-C or Ctrl-D at a prompt. */
export class PromptCancelledError extends Error {
  constructor() {
    super('Cancelled');
  }
}

/** Reads the whole of stdin and drops one trailing newline. */
export async function readPasswordFromStdin(): Promise<string> {
  let input = '';
  stdin.setEncoding('utf8');
  for await (const chunk of stdin) input += chunk as string;
  return input.replace(/\r?\n$/, '');
}

/** Prompts on the terminal without echoing what is typed. */
export function promptHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    // One entry per code point, so backspace removes a whole character.
    const chars: string[] = [];
    const finish = (error?: Error) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(chars.join(''));
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return finish();
        if (char === '\u0003' || char === '\u0004') {
          return finish(new PromptCancelledError());
        }
        if (char === '\u007f' || char === '\b') {
          chars.pop();
        } else {
          chars.push(char);
        }
      }
    };
    stdout.write(prompt);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}
