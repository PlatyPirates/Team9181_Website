// Runs once when each server instance starts (Next.js instrumentation hook).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startCpuMeter } = await import("./lib/cpu-meter");
    startCpuMeter();
  }
}
