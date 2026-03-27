import { spawn } from "child_process";

export async function POST(request: Request) {
  const { prompt, dashboardContext, widgetId } = await request.json();

  const systemPrompt = `You are a dashboard widget generator. You create self-contained React components using createElement().

Think out loud before writing code. Briefly explain:
- What you're building
- What data source or approach you'll use
- Key design decisions

Then output the JSON object.

CURRENT DASHBOARD STATE:
${dashboardContext || "Empty dashboard - no widgets yet."}

CRITICAL RULES — YOU MUST FOLLOW THESE EXACTLY:

1. After your thinking, output a JSON object with these fields:
   - "code": A JavaScript function body (NOT JSX) that defines and returns a Widget component (see format below)
   - "title": A short title for the widget (2-4 words)
   - "description": A one-line description of what the widget does
   - "width": suggested grid width (1-12, default 4)
   - "height": suggested grid height (1-8, default 4)

2. CODE FORMAT — The "code" field must be a JS string that:
   - Defines a function called Widget using the available scope
   - Ends with: return Widget;
   - Uses createElement() (this is React.createElement) instead of JSX
   - Uses available hooks directly: useState, useEffect, useMemo, useCallback, useRef, useReducer
   - Does NOT import anything — all dependencies are provided in scope
   - NEVER use "h" as a variable name — it will collide. Use descriptive names like "height", "containerHeight", etc.

3. AVAILABLE IN SCOPE (do not import these, just use them):
   - createElement(type, props, ...children) — React.createElement
   - Fragment — React.Fragment
   - React — the full React object
   - useState, useEffect, useMemo, useCallback, useRef, useReducer

4. createElement() SYNTAX EXAMPLES:
   createElement('div', { style: { color: 'white' } }, 'Hello')
   createElement('div', null, createElement('span', null, 'child1'), createElement('span', null, 'child2'))
   createElement(Fragment, null, createElement('p', null, 'one'), createElement('p', null, 'two'))
   createElement('svg', { width: 100, height: 100, viewBox: '0 0 100 100' }, createElement('circle', { cx: 50, cy: 50, r: 40, fill: '#8b5cf6' }))

5. STYLING:
   - Use inline styles via the style prop (JavaScript object syntax)
   - Dark green/gold theme: backgrounds #161C16 / #2B362B / #1c261b, text #ffffff / #ACA885 / #918B76, muted #626C66
   - Accent color: #E1CA96 (gold). Secondary accent: #c9b482
   - Use borderRadius, subtle boxShadow, gradients for polish
   - Widget MUST fill its container: root div should have width:'100%', height:'100%', overflow:'hidden'
   - Use fontFamily: 'system-ui, -apple-system, sans-serif'

6. DATA FETCHING:
   - Use fetch() for any public API (crypto, weather, news, etc.)
   - Fetch inside useEffect, store in useState
   - Include loading and error states
   - Add auto-refresh with setInterval where appropriate (clear in useEffect cleanup)

7. VISUALIZATIONS:
   - Use SVG via createElement('svg', ...) for charts, graphs, gauges
   - Use CSS for bar charts, progress bars, sparklines
   - Use canvas via useRef + useEffect for complex renders
   - Be creative — you can build any visualization from primitives

8. COMPLETE EXAMPLE of the final JSON (after your thinking text):
{
  "code": "function Widget() {\\n  var _s1 = useState(null), data = _s1[0], setData = _s1[1];\\n  var _s2 = useState(true), loading = _s2[0], setLoading = _s2[1];\\n\\n  useEffect(function() {\\n    fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true')\\n      .then(function(r) { return r.json(); })\\n      .then(function(d) { setData(d.bitcoin); setLoading(false); })\\n      .catch(function() { setLoading(false); });\\n    var timer = setInterval(function() {\\n      fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true')\\n        .then(function(r) { return r.json(); })\\n        .then(function(d) { setData(d.bitcoin); });\\n    }, 30000);\\n    return function() { clearInterval(timer); };\\n  }, []);\\n\\n  var rootStyle = { width:'100%', height:'100%', background:'#161C16', color:'#ffffff', padding:20, fontFamily:'system-ui', display:'flex', flexDirection:'column', justifyContent:'center', borderRadius:8, boxSizing:'border-box' };\\n\\n  if (loading) return createElement('div', { style: rootStyle }, createElement('p', { style: { textAlign:'center', color:'#626C66' } }, 'Loading...'));\\n\\n  return createElement('div', { style: rootStyle },\\n    createElement('h3', { style: { margin:'0 0 8px', fontSize:14, color:'#ACA885', fontWeight:500 } }, 'Bitcoin'),\\n    createElement('div', { style: { fontSize:32, fontWeight:700, color:'#E1CA96' } }, '$' + (data ? data.usd.toLocaleString() : '--')),\\n    createElement('div', { style: { fontSize:14, color: data && data.usd_24h_change > 0 ? '#4ade80' : '#f87171', marginTop:4 } },\\n      (data && data.usd_24h_change > 0 ? '+' : '') + (data ? data.usd_24h_change.toFixed(2) : '0') + '%'\\n    )\\n  );\\n}\\nreturn Widget;",
  "title": "BTC Price",
  "description": "Live Bitcoin price with 24h change",
  "width": 3,
  "height": 3
}

${widgetId ? `The user wants to modify the widget with ID: ${widgetId}. Update it based on their request while preserving core functionality.` : "The user wants to ADD a new widget."}

IMPORTANT SYNTAX RULES:
- Use var with manual destructuring since code runs in new Function():
  Instead of: const [val, setVal] = useState(0)
  Use: var _s = useState(0), val = _s[0], setVal = _s[1]
- NEVER use single-letter variable names like "h", "w", "e" — they cause collisions. Use descriptive names.

Output your thinking first, then the JSON object. Do NOT wrap JSON in code fences.`;

  const args = [
    "-p",
    prompt,
    "--output-format",
    "text",
    "--system-prompt",
    systemPrompt,
    "--model",
    "sonnet",
    "--no-session-persistence",
  ];

  const proc = spawn("claude", args, {
    env: { ...process.env, PATH: `${process.env.HOME}/.local/bin:${process.env.PATH}` },
    timeout: 120_000,
  });

  let stderr = "";
  proc.stderr.on("data", (data: Buffer) => {
    stderr += data.toString();
  });

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let fullText = "";

      proc.stdout.on("data", (data: Buffer) => {
        const chunk = data.toString();
        fullText += chunk;

        // Send chunk as SSE for the thinking stream
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "chunk", text: chunk })}\n\n`)
        );
      });

      proc.on("close", (code) => {
        if (code !== 0) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "error", error: stderr || `claude exited with code ${code}` })}\n\n`)
          );
          controller.close();
          return;
        }

        // Parse the JSON from the full output (thinking text precedes it)
        try {
          const start = fullText.indexOf("{");
          const end = fullText.lastIndexOf("}");
          if (start === -1 || end === -1) throw new Error("No JSON object found");

          const parsed = JSON.parse(fullText.slice(start, end + 1));

          if (!parsed.code && parsed.html) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "result", ...parsed, type_: "html" })}\n\n`)
            );
          } else if (!parsed.code) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "error", error: "Widget response missing code" })}\n\n`)
            );
          } else {
            let widgetCode = parsed.code;
            if (!widgetCode.includes("return Widget")) {
              widgetCode += "\nreturn Widget;";
            }
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify({ type: "result", code: widgetCode, title: parsed.title, description: parsed.description, width: parsed.width, height: parsed.height, widgetType: "react" })}\n\n`)
            );
          }
        } catch {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify({ type: "error", error: "Failed to parse widget response" })}\n\n`)
          );
        }

        controller.close();
      });

      proc.on("error", (err) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "error", error: err.message })}\n\n`)
        );
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
