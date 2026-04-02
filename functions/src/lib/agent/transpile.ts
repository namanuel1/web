import { transform } from "sucrase";

export function transpileAndValidate(
  jsx: string,
): { code: string; error?: undefined } | { code?: undefined; error: string } {
  let source = jsx.trim();

  // Strip import statements — all dependencies (React, hooks, etc.)
  // are injected as function parameters at runtime.
  source = source.replace(/^import\s+.*?['";]\s*$/gm, "");

  if (!source.includes("export default")) {
    source += "\nexport default Widget;";
  }
  source = source.replace(/export\s+default\s+Widget\s*;?/g, "");

  try {
    const { code: transpiled } = transform(source, {
      transforms: ["jsx", "typescript"],
      jsxRuntime: "classic",
      jsxPragma: "createElement",
      jsxFragmentPragma: "Fragment",
      production: true,
    });

    const finalCode = `${transpiled}\nreturn Widget;`;

    try {
      new Function(
        "React",
        "createElement",
        "Fragment",
        "useState",
        "useEffect",
        "useMemo",
        "useCallback",
        "useRef",
        "useReducer",
        "useWidgetState",
        finalCode,
      );
    } catch (err) {
      return {
        error: `Compilation failed: ${err instanceof Error ? err.message : String(err)}`,
      };
    }

    return { code: finalCode };
  } catch (err) {
    return {
      error: `JSX transpile failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
