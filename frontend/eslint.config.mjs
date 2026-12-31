import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/** Two letters in a row, in any script. An address is fine. */
const WORDS = "/^(?!https:).*\\p{L}{2}/su";
const SPOKEN = "/^(aria-label|title|alt|placeholder|label|hint|description|intro|action|text)$/";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/pdfjs/**",
  ]),
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: {
      // Text that someone forgot to put in messages/.
      "no-restricted-syntax": [
        "error",
        ...[
          `JSXText[value=${WORDS}]`,
          ...[
            `Literal[value=${WORDS}]`,
            `ConditionalExpression > Literal[value=${WORDS}]`,
            `TemplateLiteral > TemplateElement[value.raw=${WORDS}]`,
          ].flatMap((words) => [
            `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > ${words}`,
            `JSXAttribute[name.name=${SPOKEN}] > JSXExpressionContainer > ${words}`,
          ]),
          `JSXAttribute[name.name=${SPOKEN}] > Literal[value=${WORDS}]`,
          `CallExpression[callee.object.name="toast"] > Literal[value=${WORDS}]`,
          // A label or a title in a list, which starts with a capital or has several words.
          "Property[key.name=/^(done|title|description|label|question)$/] > Literal[value=/^\\p{Lu}|\\s/u]",
        ].map((selector) => ({
          selector,
          message: "Put words for people in messages/en.json and show them with useTranslations().",
        })),
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next/link",
              message: "Use Link from @/i18n/navigation, which keeps the language.",
            },
            {
              name: "next/navigation",
              importNames: ["useRouter", "usePathname", "redirect", "permanentRedirect"],
              message: "Use the ones from @/i18n/navigation, which keep the language.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
