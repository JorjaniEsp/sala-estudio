/**
 * Colores de sintaxis livianos para Java, JavaScript/TypeScript, SQL, Python y PHP.
 * Construye nodos con textContent: nunca interpreta HTML.
 */
const CLAVES = new Set(`
abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record sealed permits yield
async await function let of in typeof delete export from as get set constructor debugger with null undefined true false NaN Infinity type namespace declare readonly keyof any unknown never
def elif except lambda nonlocal pass raise global and or not is None True False self
echo fn match use
SELECT FROM WHERE INSERT INTO VALUES UPDATE DELETE CREATE TABLE ALTER DROP JOIN LEFT RIGHT INNER OUTER ON GROUP BY ORDER HAVING LIMIT OFFSET AS AND OR NOT NULL IS IN LIKE BETWEEN DISTINCT PRIMARY KEY FOREIGN REFERENCES INDEX VIEW UNION ALL CASE WHEN THEN END BEGIN COMMIT ROLLBACK DEFAULT CONSTRAINT UNIQUE CHECK EXISTS RETURNS DECLARE PROCEDURE TRIGGER
`.split(/\s+/).filter(Boolean));

const TOKEN = new RegExp([
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|--\s[^\n]*|(?:^|(?<=\s))#\s[^\n]*)/.source,              // 1 comentario
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/.source,                  // 2 texto
  /(\b\d[\d_]*(?:\.\d+)?[fFdDlL]?\b)/.source,                                            // 3 número
  /(@\w+)/.source,                                                                       // 4 anotación
  /(\b[A-Za-z_$][\w$]*\b)/.source,                                                       // 5 palabra
].join("|"), "gm");

export function resaltar(texto) {
  const fragmento = document.createDocumentFragment();
  let ultimo = 0;
  const trozo = (t, clase) => {
    if (!t) return;
    if (!clase) return fragmento.append(t);
    fragmento.append(Object.assign(document.createElement("span"), { className: clase, textContent: t }));
  };
  for (const m of texto.matchAll(TOKEN)) {
    trozo(texto.slice(ultimo, m.index));
    const [t, comentario, cadena, numero, anotacion, palabra] = m;
    let clase = null;
    if (comentario) clase = "s-com";
    else if (cadena) clase = "s-txt";
    else if (numero) clase = "s-num";
    else if (anotacion) clase = "s-ano";
    else if (palabra) {
      if (CLAVES.has(palabra) || CLAVES.has(palabra.toUpperCase()) && /^[A-Z]+$/.test(palabra)) clase = "s-cla";
      else if (texto[m.index + t.length] === "(") clase = "s-fun";
      else if (/^[A-Z][a-z]/.test(palabra)) clase = "s-tip";
    }
    trozo(t, clase);
    ultimo = m.index + t.length;
  }
  trozo(texto.slice(ultimo));
  return fragmento;
}

/* ---------- ¿es código o un mensaje normal? ---------- */
const CERCA = /^\s*```[\w+-]*\n([\s\S]*?)\n?```\s*$/;
/** Quita las cercas ``` si el mensaje viene envuelto en ellas. */
export const sinCercas = (texto) => texto.match(CERCA)?.[1] ?? texto;

const PISTAS = [
  [/[;{}]\s*(\/\/.*)?$/m, 2],                                   // línea que termina en ; { }
  [/^\s*(<\?php|#!\/|<!doctype|<\/?[a-z][\w-]*(\s[^>]*)?>)/im, 2], // php, scripts, html
  [/^\s*(select\s.+\sfrom|insert\s+into|update\s+\w+\s+set|delete\s+from|create\s+(table|view|index|database)|alter\s+table|drop\s+table)\b/im, 2],
  [/^\s*(import|package|from)\s+[\w.*{]+/m, 1],
  [/^\s*(public|private|protected|static|final|class|interface|function|const|let|var|def|return|async|export)\s+[\w<({[]/m, 1],
  [/^\s*(int|long|double|float|boolean|char|String|var|let|const)\s+\w+\s*(=|;)/m, 2],
  [/^\s*@\w+(\(.*\))?\s*$/m, 1],
  [/\w+\.\w+\([^)]*\)/, 1],                                     // objeto.metodo(...)
  [/=>|->|::|&&|\|\||[!=]=|\+\+|<\w+>/, 1],
  [/^\s*[\w$.[\]]+\s*[-+*/]?=\s*\S/m, 1],                       // asignación
  [/^\s*(def|class|for|if|while|elif|else|try|except)\b.*:\s*$/m, 2], // python
  [/^\s*((npm|npx|mvn|pip) (install|i|run|ci|create|clean|package|test)\b|git (add|commit|push|pull|clone|status|checkout|switch|branch|merge|log|init|remote|stash|diff|reset|rebase)\b|docker (compose|run|build|ps|exec|images|pull)\b|(sudo|curl|mkdir|cd|java|javac|node|python3?)\s+[./~\w-]*[./~-][\w./-]*)/m, 2],
  [/\n(\t| {2,})\S/, 1],                                        // líneas con sangría
];
export function esCodigo(texto) {
  if (CERCA.test(texto)) return true;
  let puntos = 0;
  for (const [patron, valor] of PISTAS) if (patron.test(texto) && (puntos += valor) >= 2) return true;
  return false;
}

export function lenguajeDe(texto) {
  if (/<\?php|\$\w+\s*(=|->)/.test(texto)) return "php";
  if (/^\s*(select|insert|update|delete|create|alter|drop|with)\s/i.test(texto)) return "sql";
  if (/\b(public|private|protected)\s+[\w<]|System\.out|^\s*import\s+java|@Override|\bString\s+\w+/m.test(texto)) return "java";
  if (/^\s*(def|class|for|if|while|elif|else)\b.*:\s*$/m.test(texto)) return "python";
  if (/\b(const|let|function)\s|=>|console\./.test(texto)) return "javascript";
  if (/^\s*<[a-z!]/i.test(texto)) return "html";
  if (/^\s*(npm|npx|git|docker|cd|mvn|pip|curl|sudo|ls|mkdir)\s/m.test(texto)) return "bash";
  if (/^\s*(int|long|double|float|boolean|char)\s+\w+\s*(=|;)/m.test(texto)) return "java";
  return "";
}
