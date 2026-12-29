import globals from "globals";

// A catch clause must use its error or contain a comment saying why it is ignored.
const catchMustUseError = {
  meta: {
    type: "problem",
    docs: { description: "Require catch clauses to use their error or explain why it is ignored" },
    schema: [],
    messages: {
      ignored: "Catch clause must use its error or contain a comment explaining why it is ignored.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode;

    function isReference(node, parent) {
      if (!parent) return true;
      if (parent.type === "MemberExpression" && parent.property === node && !parent.computed) return false;
      if (parent.type === "Property" && parent.key === node && !parent.computed && !parent.shorthand) return false;
      if (parent.type === "MethodDefinition" && parent.key === node) return false;
      if (parent.type === "LabeledStatement" && parent.label === node) return false;
      if ((parent.type === "BreakStatement" || parent.type === "ContinueStatement") && parent.label === node) return false;
      return true;
    }

    function references(node, name) {
      if (!node || typeof node.type !== "string") return false;
      if (node.type === "Identifier" && node.name === name && isReference(node, node.parent)) return true;
      for (const key of Object.keys(node)) {
        if (key === "parent" || key === "loc" || key === "range") continue;
        const child = node[key];
        if (Array.isArray(child)) {
          if (child.some((item) => references(item, name))) return true;
        } else if (references(child, name)) {
          return true;
        }
      }
      return false;
    }

    return {
      CatchClause(node) {
        if (sourceCode.getCommentsInside(node).length > 0) return;
        const param = node.param;
        if (!param || param.type !== "Identifier" || !references(node.body, param.name)) {
          context.report({ node, messageId: "ignored" });
        }
      },
    };
  },
};

const hostCall = {
  selector:
    "CallExpression[callee.type='MemberExpression'][callee.property.type='Identifier'][callee.property.name=/^(RequestAsync|RunAsync|FetchAsync)$/]",
  message:
    "Call host services through loader.js instead of calling .RequestAsync, .RunAsync or .FetchAsync directly.",
};

const localHelper = {
  selector: "FunctionDeclaration[id.name=/^(isTable|vals|clamp|toNumber|toNumberText|clear|utcDate)$/]",
  message:
    "Use the shared helper from lib.js instead of declaring isTable, vals, clamp, toNumber, clear or utcDate here.",
};

const levelTernary = {
  selector:
    "ConditionalExpression[consequent.type='Literal'][consequent.value='status-danger'][alternate.type='ConditionalExpression'][alternate.consequent.type='Literal'][alternate.consequent.value='status-warning']",
  message: "Use Windows.levelColor(level, calm) instead of repeating the status-danger/status-warning ternary.",
};

export default [
  {
    ignores: ["node_modules/**", ".git/**"],
  },
  {
    files: ["*.js", "scripts/**/*.{js,mjs,cjs}", "test/**/*.js", "testing/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: {
        ...globals.node,
        task: "writable",
      },
    },
    plugins: {
      local: {
        rules: {
          "catch-must-use-error": catchMustUseError,
        },
      },
    },
    rules: {
      "no-undef": "error",
      "no-shadow": "error",
      "no-empty": "error",
      "no-unused-vars": [
        "error",
        {
          varsIgnorePattern: "^_$",
          argsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
      "local/catch-must-use-error": "error",
      "no-restricted-syntax": ["error", hostCall, localHelper, levelTernary],
      // Ratchet: set to the largest there is today. Only ever lower these three limits.
      "max-lines": ["error", { max: 460, skipBlankLines: false, skipComments: false }],
      "max-lines-per-function": ["error", { max: 385, skipBlankLines: false, skipComments: false }],
      complexity: ["error", 40],
    },
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
    },
  },
  {
    files: ["loader.js"],
    rules: {
      "no-restricted-syntax": ["error", localHelper, levelTernary],
    },
  },
  {
    files: ["lib.js"],
    rules: {
      "no-restricted-syntax": ["error", hostCall, levelTernary],
    },
  },
  {
    files: ["windows.js"],
    rules: {
      "no-restricted-syntax": ["error", hostCall, localHelper],
    },
  },
  {
    files: ["test/**/*.js", "testing/**/*.js"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
];
