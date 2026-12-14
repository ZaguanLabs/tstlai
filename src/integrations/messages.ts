type Messages = Record<string, any>;
type Message = { path: string[]; text: string };

/** Keep actual property names so a literal "nav.home" can coexist with nested nav.home. */
export function flattenMessages(source: Messages): Message[] {
  const result: Message[] = [];
  function visit(messages: Messages, prefix: string[]) {
    for (const [key, value] of Object.entries(messages)) {
      const path = [...prefix, key];
      if (typeof value === 'string') result.push({ path, text: value });
      else if (value && typeof value === 'object') visit(value, path);
    }
  }
  visit(source, []);
  return result;
}

export function getMessage(messages: Messages, key: string): any {
  if (Object.prototype.hasOwnProperty.call(messages, key)) return messages[key];
  let value: any = messages;
  for (const part of key.split('.')) {
    if (value == null || !Object.prototype.hasOwnProperty.call(value, part)) return undefined;
    value = value[part];
  }
  return value;
}

/** Write an existing path from flattenMessages. React updates copy shared branches first. */
export function setMessage(messages: Messages, path: string[], text: string, copyBranches = false) {
  let parent = messages;
  for (const key of path.slice(0, -1)) {
    if (!Object.prototype.hasOwnProperty.call(parent, key)) throw new Error('Missing message path');
    const child = parent[key];
    if (copyBranches) parent[key] = Array.isArray(child) ? [...child] : { ...child };
    parent = parent[key];
  }
  Object.defineProperty(parent, path[path.length - 1], {
    value: text,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}
