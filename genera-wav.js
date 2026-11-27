import "dotenv/config"
import * as sdk from "microsoft-cognitiveservices-speech-sdk"

//Lectura de .env
const { SPEECH_ENDPOINT, SPEECH_KEY, SPEECH_VOICE } = process.env

if (!SPEECH_ENDPOINT || !SPEECH_KEY){
  console.error("Faltan definir parámetros de Foundry AI")
  process.exit(1)
}

//Creación (activación) del servicio
const speechConfig = sdk.SpeechConfig.fromEndpoint(
  new URL(SPEECH_ENDPOINT), SPEECH_KEY
)

//Si no se ha definido entra el nombre por defecto 
speechConfig.speechSynthesisVoiceName = SPEECH_VOICE || "es-PE-CamilaNeural" 

//Configuracion previo a la generacion 
const audioConfig = sdk.AudioConfig.fromAudioFileOutput("salida.wav")
const synthesizer = new sdk.SpeechSynthesizer(speechConfig, audioConfig)

//ELtexto que se generara en un archivo wav (ondas / sonido )
const texto = `La tecnología de síntesis de voz ha evolucionado rápidamente en los últimos años,
permitiendo que las aplicaciones conviertan texto escrito en audio natural y fluido en cuestión de segundos.
Gracias a los modelos neuronales en la nube, hoy es posible elegir distintos idiomas, acentos y entonaciones.`

//Generar el audio 
//synthesizer.speakTextAsync(texto, () => {})
synthesizer.speakTextAsync(texto, (result) => {
  if(result.reason === sdk.ResultReason.SynthesizingAudioCompleted){
    console.log("Audio generado, verifique salida.wav")
  }else{
    console.error("Error:", result.errorDetails)
  }
  synthesizer.close()
}, (error) => {
  console.error("Error en el servicio:", error)
  synthesizer.close()
})