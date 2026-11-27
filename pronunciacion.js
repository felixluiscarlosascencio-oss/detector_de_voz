import "dotenv/config"
import * as sdk from "microsoft-cognitiveservices-speech-sdk"
import readline from "node:readline/promises"
import { spawn, execSync } from "node:child_process"

const { SPEECH_ENDPOINT, SPEECH_KEY, PA_LANGUAGE, MIC_DEVICE } = process.env

if (!SPEECH_ENDPOINT || !SPEECH_KEY) {
  console.error("Es necesario el endpoint y la clave, verifique .env")
  process.exit(1)
}

if (!MIC_DEVICE) {
  console.error("Debe definir el input para el generador de ondas (micrófono)")
  process.exit(1)
}

function limpiarFfmpegColgado() {
  if (process.platform === "win32") {
    try {
      execSync("taskkill /F /IM ffmpeg.exe /T", { stdio: "ignore" })
    } catch {
      // No había instancias de ffmpeg corriendo
    }
  }
}

const FRUTAS = [
  "apple",
  "banana",
  "strawberry",
  "pineapple",
  "watermelon",
  "cherry",
  "orange",
  "grape",
]

const speechConfig = sdk.SpeechConfig.fromEndpoint(
  new URL(SPEECH_ENDPOINT),
  SPEECH_KEY
)

speechConfig.speechRecognitionLanguage = PA_LANGUAGE || "en-US"

function evaluarPalabra(palabra) {
  return new Promise((resolve, reject) => {
    limpiarFfmpegColgado()

    const pushStream = sdk.AudioInputStream.createPushStream(
      sdk.AudioStreamFormat.getWaveFormatPCM(16000, 16, 1)
    )

    const audioConfig = sdk.AudioConfig.fromStreamInput(pushStream)
    const recognizer = new sdk.SpeechRecognizer(speechConfig, audioConfig)

    // El último parámetro detecta omisiones, inserciones y errores
    const pronConfig = new sdk.PronunciationAssessmentConfig(
      palabra,
      sdk.PronunciationAssessmentGradingSystem.HundredMark,
      sdk.PronunciationAssessmentGranularity.Phoneme,
      true
    )
    pronConfig.applyTo(recognizer)

    const ffmpeg = spawn(
      "ffmpeg",
      [
        "-loglevel", "error",
        "-f", "dshow",
        "-i", `audio=${MIC_DEVICE}`,
        "-ar", "16000",
        "-ac", "1",
        "-f", "s16le",
        "pipe:1",
      ],
      { stdio: ["ignore", "pipe", "pipe"] }
    )

    let terminado = false
    let escuchando = false

    const cerrar = () => {
      if (terminado) return
      terminado = true

      try {
        recognizer.stopContinuousRecognitionAsync?.(() => {}, () => {})
      } catch {
        // Ignorar errores al detener
      }

      try {
        recognizer.close()
      } catch {
        // Ignorar errores al cerrar
      }

      try {
        pushStream.close()
      } catch {
        // Ignorar errores al cerrar stream
      }

      if (!ffmpeg.killed) {
        ffmpeg.kill("SIGKILL")
      }
    }

    ffmpeg.on("error", (error) => {
      cerrar()
      reject(
        error.code === "ENOENT" ? new Error("No se encontró FFmpeg") : error
      )
    })

    ffmpeg.stderr.on("data", (error) => {
      const msg = error.toString().trim()
      if (msg) console.error(`[ffmpeg] ${msg}`)
    })

    ffmpeg.stdout.once("data", () => {
      escuchando = true
      console.log("Habla ahora...")
    })

    ffmpeg.stdout.on("data", (data) => {
      if (!terminado) {
        pushStream.write(data)
      }
    })

    recognizer.recognizeOnceAsync(
      (result) => {
        let salida

        if (result.reason === sdk.ResultReason.RecognizedSpeech) {
          const pa = sdk.PronunciationAssessmentResult.fromResult(result)
          const palabraDetalle = pa.detailResult?.Words?.[0]

          salida = {
            ok: true,
            reconocido: result.text,
            pronunciacion: pa.pronunciationScore,
            precision: pa.accuracyScore,
            fluidez: pa.fluencyScore,
            completitud: pa.completenessScore,
            tipoError: palabraDetalle?.PronunciationAssessment?.ErrorType ?? "None",
            fonemas: (palabraDetalle?.Phonemes ?? []).map((p) => ({
              fonema: p.Phoneme,
              puntaje:
                p.PronunciationAssessment?.AccuracyScore ??
                p.PronunciationAssessment?.accuracyScore,
            })),
          }
        } else if (result.reason === sdk.ResultReason.NoMatch) {
          salida = {
            ok: false,
            motivo: escuchando
              ? "No se detectó la voz"
              : "No llegó audio del micrófono (revisa MIC_DEVICE)",
          }
        } else {
          const detalle = sdk.CancellationDetails.fromResult(result)
          salida = {
            ok: false,
            motivo: detalle.errorDetails || "Reconocimiento cancelado",
          }
        }

        cerrar()
        resolve(salida)
      },
      (error) => {
        cerrar()
        reject(new Error(String(error)))
      }
    )
  })
}

function nivel(puntaje) {
  if (puntaje >= 80) return "Excelente"
  if (puntaje >= 60) return "Aceptable"
  return "Necesita práctica"
}

function mostrarResultado(palabra, r) {
  if (!r.ok) {
    console.log(r.motivo)
    return
  }

  console.log(`Palabra objetivo: ${palabra}`)
  console.log(`Reconocido: ${r.reconocido}`)
  console.log(`Pronunciación: ${r.pronunciacion} (${nivel(r.pronunciacion)})`)
  console.log(`Precisión: ${r.precision}`)
  console.log(`Fluidez: ${r.fluidez}`)
  console.log(`Completitud: ${r.completitud}`)

  if (r.tipoError !== "None") {
    console.log(`Tipo de error: ${r.tipoError}`)
  }

  if (r.fonemas.length > 0) {
    console.log(
      "Fonemas:",
      r.fonemas.map((f) => `${f.fonema} (${f.puntaje ?? "-"})`).join(", ")
    )
  }
}

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  const resultados = []

  console.log("Evaluación de pronunciación Inglés")
  console.log(`Total de palabras: ${FRUTAS.length}`)

  try {
    for (const palabra of FRUTAS) {
      console.log(`\nPalabra: ${palabra}`)
      const respuesta = (
        await rl.question(
          "[Enter] para grabar, [s] para saltar, [q] para salir\n"
        )
      )
        .trim()
        .toLowerCase()

      if (respuesta === "q") break
      if (respuesta === "s") continue

      try {
        const r = await evaluarPalabra(palabra)
        mostrarResultado(palabra, r)
        if (r.ok) resultados.push({ palabra, ...r })
      } catch (e) {
        console.error(e?.cause?.code ? `${e.message} (${e.cause.code})` : e)
      }
    }
  } finally {
    limpiarFfmpegColgado()
    rl.close()
  }

  if (resultados.length > 0) {
    console.log("\n*** RESUMEN ***")
    console.table(
      resultados.map((r) => ({
        palabra: r.palabra,
        pronunciacion: r.pronunciacion,
        precision: r.precision,
        nivel: nivel(r.pronunciacion),
      }))
    )
  }
}

main()