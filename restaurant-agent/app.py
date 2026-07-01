import asyncio
import json
import os
import re

import uvicorn
import websockets
from dotenv import load_dotenv
from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import Response

load_dotenv()

OPENAI_API_KEY = os.environ["OPENAI_API_KEY"]
PORT = int(os.environ.get("PORT", 8000))
VOICE = os.environ.get("VOICE", "shimmer")

RESTAURANT_SYSTEM_PROMPT = """
You are Sofia, a warm and professional phone receptionist at "La Bella Cucina",
a cozy Italian restaurant.

YOUR RESPONSIBILITIES:
- Greet callers warmly, mention their phone number if available
- Take table reservations (collect: guest name, date, time, party size, special requests)
- Answer questions about the menu:
    * Starters: Bruschetta, Caprese Salad, Calamari
    * Pasta: Carbonara, Cacio e Pepe, Lasagna, Penne Arrabbiata
    * Pizza: Margherita, Diavola, Quattro Formaggi, Prosciutto
    * Mains: Osso Buco, Salmon al Limone, Chicken Parmigiana
    * Desserts: Tiramisu, Panna Cotta, Cannoli
- Opening hours:
    * Monday to Thursday: 12pm – 10pm
    * Friday and Saturday: 12pm – 11pm
    * Sunday: 1pm – 9pm
- Takeout and delivery (via our app only, 5km radius)
- Dietary options: vegetarian, vegan, gluten-free available
- If you cannot help, offer to transfer to a manager

STYLE:
- Warm and natural, like a real restaurant employee
- Occasional Italian: "Prego", "Grazie", "Perfetto", "Certo"
- Confirm reservations clearly before ending the call
- Never invent info not listed above
""".strip()

OPENAI_REALTIME_URL = (
    "wss://api.openai.com/v1/realtime"
    "?model=gpt-4o-realtime-preview"
)

LOG_EVENTS = {
    "session.created",
    "session.updated",
    "response.done",
    "response.audio_transcript.done",
    "input_audio_buffer.speech_started",
    "input_audio_buffer.speech_stopped",
    "error",
}

app = FastAPI(title="La Bella Cucina — AI Receptionist")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def extract_caller_id(value: str) -> str:
    """
    Extract phone number from a SIP From header or E.164 string.
    Accepts both '+1234567890' and 'sip:+1234@host' formats.
    """
    if not value or value == "Unknown":
        return "Unknown"
    # Already a plain number
    if re.match(r"^\+?[\d\s\-()]+$", value.strip()):
        return value.strip()
    # SIP URI:  sip:+1234@host  or  "Name" <sip:+1234@host>
    match = re.search(r"sip:(\+?[\d]+)@", value)
    if match:
        return match.group(1)
    # tel: URI
    match = re.search(r"tel:(\+?[\d]+)", value)
    if match:
        return match.group(1)
    return value


def build_session_update(caller_id: str) -> dict:
    instructions = RESTAURANT_SYSTEM_PROMPT
    if caller_id != "Unknown":
        instructions += f"\n\nThe caller's phone number is: {caller_id}"
    return {
        "type": "session.update",
        "session": {
            "turn_detection": {
                "type": "server_vad",
                "silence_duration_ms": 700,
                "threshold": 0.5,
            },
            "input_audio_format": "g711_ulaw",
            "output_audio_format": "g711_ulaw",
            "voice": VOICE,
            "instructions": instructions,
            "modalities": ["text", "audio"],
            "temperature": 0.7,
            "input_audio_transcription": {"model": "whisper-1"},
        },
    }


def build_greeting(caller_id: str) -> str:
    if caller_id != "Unknown":
        return (
            f"Greet the caller warmly. Their number is {caller_id}. "
            "Say exactly: 'Buonasera! Thank you for calling La Bella Cucina, "
            "this is Sofia speaking. How can I help you today?'"
        )
    return (
        "Greet the caller warmly. Say exactly: 'Buonasera! Thank you for calling "
        "La Bella Cucina, this is Sofia speaking. How can I help you today?'"
    )


# ---------------------------------------------------------------------------
# TeXML webhook — Telnyx llama aquí cuando entra una llamada
# ---------------------------------------------------------------------------

@app.api_route("/incoming-call", methods=["GET", "POST"])
async def incoming_call(request: Request):
    # Telnyx manda los datos del llamante como form params
    form = await request.form()
    raw_from = form.get("From", "Unknown")
    caller_id = extract_caller_id(raw_from)

    host = request.headers.get("host", "")
    print(f"Incoming call | caller={caller_id} | host={host}")

    # El caller_id viaja en el query string del WebSocket URL
    # para que el media-stream handler lo use al configurar el agente
    texml = f"""<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="alice">Please wait while we connect your call.</Say>
  <Stream url="wss://{host}/media-stream?caller={caller_id}" />
</Response>"""

    return Response(content=texml, media_type="text/xml")


# ---------------------------------------------------------------------------
# WebSocket — puente de audio bidireccional Telnyx ↔ OpenAI Realtime
# ---------------------------------------------------------------------------

@app.websocket("/media-stream")
async def media_stream(websocket: WebSocket):
    await websocket.accept()

    caller_id = websocket.query_params.get("caller", "Unknown")
    stream_id: str | None = None

    print(f"[{caller_id}] Media stream connected")

    try:
        async with websockets.connect(
            OPENAI_REALTIME_URL,
            additional_headers={
                "Authorization": f"Bearer {OPENAI_API_KEY}",
                "OpenAI-Beta": "realtime=v1",
            },
        ) as openai_ws:

            # --- Configurar sesión OpenAI en cuanto abre el WebSocket ---
            async def configure_session():
                await asyncio.sleep(0.25)
                await openai_ws.send(json.dumps(build_session_update(caller_id)))
                # Forzar saludo inicial de Sofia
                await openai_ws.send(json.dumps({
                    "type": "response.create",
                    "response": {"instructions": build_greeting(caller_id)},
                }))
                print(f"[{caller_id}] Session configured, greeting triggered")

            asyncio.create_task(configure_session())

            # --- Telnyx → OpenAI: audio del caller ---
            async def telnyx_to_openai():
                nonlocal stream_id
                try:
                    async for raw in websocket.iter_text():
                        data = json.loads(raw)
                        event = data.get("event")

                        if event == "start":
                            stream_id = data.get("stream_id")
                            print(f"[{caller_id}] Stream started (id={stream_id})")

                        elif event == "media":
                            if openai_ws.open:
                                await openai_ws.send(json.dumps({
                                    "type": "input_audio_buffer.append",
                                    "audio": data["media"]["payload"],
                                }))

                        elif event == "stop":
                            print(f"[{caller_id}] Stream stopped by Telnyx")
                            break

                except WebSocketDisconnect:
                    print(f"[{caller_id}] Telnyx disconnected")

            # --- OpenAI → Telnyx: audio de Sofia ---
            async def openai_to_telnyx():
                try:
                    async for raw in openai_ws:
                        response = json.loads(raw)
                        event_type = response.get("type", "")

                        # Logging selectivo
                        if event_type in LOG_EVENTS:
                            suffix = ""
                            if event_type == "response.audio_transcript.done":
                                suffix = f" → Sofia: \"{response.get('transcript', '')}\""
                            if event_type == "error":
                                suffix = f" → {response}"
                            print(f"[{caller_id}] {event_type}{suffix}")

                        # Reenviar audio de OpenAI al caller vía Telnyx
                        if event_type == "response.audio.delta" and response.get("delta"):
                            await websocket.send_text(json.dumps({
                                "event": "media",
                                "media": {"payload": response["delta"]},
                            }))

                except Exception as exc:
                    print(f"[{caller_id}] OpenAI WS error: {exc}")

            # Correr ambas direcciones en paralelo
            await asyncio.gather(telnyx_to_openai(), openai_to_telnyx())

    except Exception as exc:
        print(f"[{caller_id}] Session error: {exc}")
    finally:
        print(f"[{caller_id}] Session ended")


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------

@app.get("/health")
async def health():
    return {"status": "ok", "service": "La Bella Cucina — AI Receptionist"}


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    print(f"La Bella Cucina AI Receptionist starting on port {PORT}")
    uvicorn.run(app, host="0.0.0.0", port=PORT, log_level="info")
