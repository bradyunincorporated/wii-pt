# Voice and thinking path

The spoken coach and the model that thinks for it are two different models, joined by this app.

```
person ⇄ gpt-live-1.1 (WebRTC, speech both ways)
              │ session.delegation.created
              ▼
        browser (apps/frontend/src/lib/voice.ts)
              │ POST /api/voice/think  { question, context, imageDataUrl? }
              ▼
   Worker (deploy/worker.js)  or  Express (apps/backend/server.ts)
              │ POST /v1/responses   model gpt-6.1-terra, service_tier "fast"
              ▼
        answer ─► browser ─► session.commentary.append { delegation_id } ─► spoken
```

1. The live model hears a question it should not answer alone and raises a client delegation.
2. The browser sends the person's last words and a short note of where the session is (step, count,
   whether the camera can follow them) to `/api/voice/think`. A still photo is attached only when the
   person has switched on "Let the coach look when I ask" and asks something that needs a look
   ("what can you see?", "how is this?", "is this too high?").
3. The Worker and the Express backend build the same upstream request from `shared/voice-core.js`.
4. The answer goes back to the live model against the same `delegation_id`, and the coach says it.

A newer question cancels the one before it: the browser aborts the older request and closes that
delegation with a quiet note, so a stale answer is never spoken. Ending the call cancels any request in
flight. If the helper fails or times out (12 s), the coach is told to say so in one sentence; nothing
is made up.

## Who speaks first

The lab call (`mode` not `guided`) is created with `wake_policy: { type: "speech" }` and
`idle_timeout_s: 30`, so the model waits for the person. The guided session leaves both out: its
coach has to give the first instruction, and a call that waits for speech cannot. Inference
therefore stays active for the length of a guided call, which ends when the session ends or the
person presses Stop.

## Fast setting

Requests to the thinking model carry `service_tier: "fast"`, OpenAI's documented Fast mode for the
Responses API. It is applied in one place (`buildThinkingRequest` in `shared/voice-core.js`), so the
Worker and the local backend cannot drift. Alongside it the request uses `reasoning.effort: "low"`,
`max_output_tokens: 400`, `store: false` and a short prompt, because the answer is one or two spoken
sentences.

`/api/voice/think` returns the tier that was asked for and the tier OpenAI reports it served
(`requestedServiceTier`, `serviceTier`), plus the model and the time taken. There is no fallback
model or provider. If the account is not entitled to Fast mode, OpenAI serves the request on another
tier and `serviceTier` shows which; the app does not hide that.

| Setting | Default | Accepted values |
| --- | --- | --- |
| `OPENAI_LIVE_MODEL` | `gpt-live-1.1` | a live model id |
| `OPENAI_VISION_MODEL` | `gpt-6.1-terra` | the thinking model id |
| `OPENAI_THINKING_SERVICE_TIER` | `fast` | `fast`, `priority`, `default`, `auto` |
| `OPENAI_THINKING_REASONING_EFFORT` | `low` | `none`, `low`, `medium`, `high` |
| `OPENAI_API_BASE` | `https://api.openai.com` | local stand-in upstream only |

A value outside the accepted list is refused with a `503` naming the setting. It is never swapped for
another value.

## Entitlement and cost

- Fast mode needs an OpenAI account with Fast (priority) processing available for `gpt-6.1-terra`.
  This has not been confirmed against the production key from this repository.
- OpenAI lists Fast mode for `gpt-6.1-terra` at twice the Standard token price. The extra cost applies
  only to thinking-helper requests, which happen when the person asks a question the live model hands
  over. The scripted steps of a session do not call the thinking model.
- The live voice call is billed separately by OpenAI and is unchanged by this setting.
- Set `OPENAI_THINKING_SERVICE_TIER=default` to return to Standard pricing.

## What leaves the device

- Microphone audio goes to OpenAI for the length of a session, only after the person presses Start
  with "Talk with the coach" on.
- The camera picture is analysed in the browser. One still photo is sent only when the photo setting is
  on and the person asks what the coach can see. The setting is off by default.
- Session notes sent with a question hold the step, the count and whether the camera can follow the
  person. They hold no measurements of range or quality.

## Checking it locally

Point the backend at a stand-in upstream with `OPENAI_API_BASE=http://127.0.0.1:<port>` and a
placeholder key, then read the request the stand-in receives. The participant app exposes a
verification hook at `/?debug=1` (see [guided-session.md](guided-session.md)) that can raise a
synthetic delegation without a microphone or a real call.
