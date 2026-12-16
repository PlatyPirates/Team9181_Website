// Runs once when each server instance starts (Next.js instrumentation hook).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startCpuMeter } = await import("./lib/cpu-meter");
    startCpuMeter();
    const { recordDeployment } = await import("./lib/deployments");
    void recordDeployment(); // in the background, so start-up doesn't wait for it
  }
}
