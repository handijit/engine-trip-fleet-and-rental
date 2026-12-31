import { launchHost } from "./launch";

/** Opens the built host once before any test: one that cannot start stops the run, not each test of it. */
const firstLaunch = async (): Promise<void> => {
  const { app } = await launchHost();
  await app.close();
};

export default firstLaunch;
