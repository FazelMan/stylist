/* Voice search (ADR 0086): hands the microphone's samples to the page in blocks of 100 ms, so the
   text can be read while the shopper still speaks. The page builds the recording (lib/voice.ts). */
class VoiceRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(Math.round(sampleRate / 10));
    this.filled = 0;
  }

  process(inputs) {
    const samples = inputs[0][0];
    // No channel: the microphone is not connected yet, or gone.
    if (!samples) return true;
    for (const sample of samples) {
      this.block[this.filled++] = sample;
      if (this.filled === this.block.length) {
        this.port.postMessage(this.block);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('voice-recorder', VoiceRecorder);
