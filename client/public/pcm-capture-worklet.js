// Browser microphone capture worklet: posts Float32Array chunks to the main
// thread, which resamples to 16 kHz and encodes 16-bit LE PCM.
// Owned file for ticket04 (client/public/pcm-capture-worklet.js).
class PcmCaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length > 0) {
      // Copy: the underlying buffer is reused by the audio graph.
      this.port.postMessage({ samples: new Float32Array(input[0]) });
    }
    return true;
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor);
