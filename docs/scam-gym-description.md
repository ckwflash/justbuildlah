# Scam Gym

**Train safe. Spot scams.**

## About the project

This project is built to train the next generation of scam-proof individuals.

We notice there is an increase in scam call cases, and we believe we can prevent this by creating a scam call trainer that trains users to sieve out real calls from fake and scam calls.

Scam Gym is a browser-based practice gym for scam awareness. The player completes an everyday task, registering a business at a fictional service portal, while receiving live phone calls. Some callers are legitimate. Some are scammers. The player has to listen, gather evidence, and decide: proceed, refuse, or hang up.

At the heart of the project is a real-time AI agent pretending to be the customer on the other side of the phone, simulating the conversation. Each caller speaks with natural, conversational Singapore English, has their own distinct voice and portrait, and responds to what you say. Nothing is a fixed script. Captions render live alongside the call, and every call leaves a transcript you can review.

## How it works

- **Receive the call.** A caller rings while you work through the task. Four callers, four voices, four personalities: some genuine, some not.
- **Gather evidence.** Ask questions, check details against the portal's trusted directory, and pay attention to what the caller asks for. Scammers leak signals; legitimate callers check out.
- **Classify and act.** Decide whether the call is legitimate, a scam, or unsure. Then act through the portal: complete the step, refuse the request, or end the exercise.
- **Debrief.** After the mission ends, get feedback with four parallel views: what really happened, the truth labels behind each caller, the harm you avoided (or took), and coaching on the signals you missed. Then replay with a varied call schedule to test yourself again.

## Why it matters

Scam prevention today is mostly posters and warnings, which is passive knowledge that fades. Scam Gym makes the scam itself the training ground: a safe, repeatable environment where people practise the exact moment of pressure that real scams depend on. The debrief doesn't just say right or wrong; it shows the evidence, so players learn the signals, not the answers.

## Built with

- **Gemini 4 Live.** Real-time native audio conversation: the callers speak, listen, and respond live, with live transcription powering the captions.
- **Google Cloud Run.** Fully serverless deployment of the single-container app (React front end + Node server).
- **Google Cloud Secret Manager.** Secure handling of the Gemini API key on the live path.

## Try it

- Live app: https://scam-gym-455239538411.asia-southeast1.run.app
- Choose **Tutorial** for a guided walkthrough, or **Play** to start the mission.
- A headset or microphone is needed to talk to the callers; captions work without one.
