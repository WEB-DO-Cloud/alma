import { COMPUTER_HOME, COMPUTER_HOME_LEGACY } from "@rakazo/core/computer-home";
import type Docker from "dockerode";

function reportedMountTargets(hostConfig: {
  Binds?: string[] | null;
  Mounts?: Array<{ Target?: string }> | null;
}): string[] {
  const targets: string[] = [];
  for (const bind of hostConfig.Binds ?? []) {
    const target = bind.split(":")[1];
    if (target?.startsWith("/")) targets.push(target);
  }
  for (const mount of hostConfig.Mounts ?? []) {
    if (mount.Target) targets.push(mount.Target);
  }
  return targets;
}

/**
 * A computer that still reports only the previous home is replaced. One that
 * reports no home mount is left alone: the inspect did not say where it is.
 */
export function computerHomeCurrent(hostConfig: {
  Binds?: string[] | null;
  Mounts?: Array<{ Target?: string }> | null;
}): boolean {
  const homes = reportedMountTargets(hostConfig).filter(
    (target) => target === COMPUTER_HOME || target === COMPUTER_HOME_LEGACY,
  );
  return homes.length === 0 || homes.includes(COMPUTER_HOME);
}

/** Both homes: a computer mounted only at the previous path is replaced on its next start. */
export function homeVolumeMatches(
  mounts: Docker.ContainerInspectInfo["HostConfig"]["Mounts"],
  volume: { name: string; subpath: string },
) {
  return [COMPUTER_HOME, COMPUTER_HOME_LEGACY].every(
    (target) =>
      mounts?.some(
        (mount) =>
          mount.Target === target &&
          mount.Type === "volume" &&
          mount.Source === volume.name &&
          mount.VolumeOptions?.Subpath === volume.subpath &&
          !mount.ReadOnly,
      ) ?? false,
  );
}
