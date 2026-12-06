// highlight.js with only the languages the Code block offers.
import hljs from "highlight.js/lib/core";
import java from "highlight.js/lib/languages/java";
import python from "highlight.js/lib/languages/python";
import cpp from "highlight.js/lib/languages/cpp";
import kotlin from "highlight.js/lib/languages/kotlin";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import xml from "highlight.js/lib/languages/xml";
import bash from "highlight.js/lib/languages/bash";
import plaintext from "highlight.js/lib/languages/plaintext";

const LANGS = { java, python, cpp, kotlin, javascript, typescript, json, yaml, xml, bash, plaintext };
for (const [name, lang] of Object.entries(LANGS)) if (!hljs.getLanguage(name)) hljs.registerLanguage(name, lang);

/** Highlighted HTML (highlight.js escapes the code itself). */
export function highlight(code: string, lang: string): string {
  const l = hljs.getLanguage(lang) ? lang : "plaintext";
  return hljs.highlight(code, { language: l, ignoreIllegals: true }).value;
}
