# Appliance option: three VM images (INS-13)

**State: design.** Nothing here is built yet. It is for customers who want Arcus Service Desk on their own hypervisor (VMware, Hyper-V, Nutanix) without running Kubernetes themselves.

## Decision

Ship **three virtual machine images** built from one pipeline, running a small embedded Kubernetes (**RKE2**) underneath and the **same Helm chart** as every other install. The customer never touches Kubernetes: a console menu and a web admin page do install, upgrade, backup and support bundles.

Why this shape:

- One deployment artefact (the chart) for every customer; the appliance is a packaging of it, not a second product.
- Three VMs give the customer something they can recognise and size: front, application, data.
- RKE2 is CIS-hardened by default, supported by SUSE, runs air-gapped, and is already in our platform matrix.

## The three VMs

| VM | Role | Runs | Size (standard) | Disks |
|---|---|---|---|---|
| `arcus-front` | Entry point | RKE2 server (control plane) + ingress controller; web pods | 4 vCPU, 8 GiB | OS 40 GB |
| `arcus-app` | Application | RKE2 agent; bff, worker, engine pods | 8 vCPU, 16 GiB | OS 40 GB, data 50 GB (engine files) |
| `arcus-data` | Data | RKE2 agent (tainted for data); MySQL 8.4, backup CronJob | 4 vCPU, 16 GiB | OS 40 GB, data 100 GB (database), backup 100 GB |

Node labels and taints pin each component to its VM (chart values: `nodeSelector`/`tolerations` per component). Storage: the RKE2 local-path provisioner on each VM's data disk (ReadWriteOnce; the appliance runs one engine pod).

**Availability.** The appliance is *not* highly available: losing `arcus-app` or `arcus-data` is an outage until the VM restarts (the hypervisor's HA restarts it, typically in minutes). Customers who need no single point of failure use the Kubernetes HA install. A later "appliance HA" variant (3 × control-plane VMs + external database) is possible but not in scope.

## Base OS

**SUSE Linux Enterprise Micro 6.x** (immutable, transactional updates, made for RKE2), with **Ubuntu Server 24.04 LTS** as the alternative for customers who require it. Both are supported distributions with security updates through the appliance's life. Images are hardened to CIS level 1, SSH off by default, a local `arcus-admin` console account only.

## Image formats

| Hypervisor | Format | Guest tools |
|---|---|---|
| VMware vSphere 7/8 | OVA (OVF with vApp properties for network/host name) | open-vm-tools |
| Microsoft Hyper-V | VHDX + a PowerShell import script (Generation 2, Secure Boot) | Hyper-V integration (in-kernel) |
| Nutanix AHV, OpenShift Virtualization, KVM | QCOW2 + cloud-init seed | Nutanix guest tools / qemu-guest-agent |

Built with Packer from one template per OS; each image is signed and has an SBOM, like the container images.

## Air-gapped by default

Each image carries the RKE2 binaries, the Arcus container images (as an RKE2 image tarball) and the chart. No internet access is needed to install. Updates arrive as one signed "update bundle" (new images + chart + OS patches) uploaded through the admin page or copied to the console.

## First run

1. Import the three images; boot `arcus-data`, `arcus-app`, then `arcus-front`.
2. The console wizard on `arcus-front` asks: IP addresses (or DHCP), DNS, NTP servers, host name, TLS certificate (upload or self-signed for a trial), administrator email and password, mail relay, optional SSO.
3. It joins the other two VMs (a join token shown on `arcus-front`, typed on the others), runs the pre-flight checker, then installs the chart with generated secrets kept in RKE2's encrypted secret store.
4. It shows the address and the administrator sign-in.

Target: product reachable less than 30 minutes after import (test A-2).

## Day 2

| Task | How |
|---|---|
| Backups | The chart's nightly CronJob on `arcus-data`, plus an optional copy to an SMB/NFS share or S3-compatible store set in the admin page |
| Upgrade | Upload the update bundle; the appliance takes a backup, imports the images, `helm upgrade`s, and patches the OS (transactional update, one VM at a time, reboot) |
| Support bundle | One button: logs, pre-flight report, versions, no customer data |
| Scale | Bigger VM (more vCPU/RAM): the chart's limits follow a size profile chosen in the admin page |

The day-2 operator ([operator-design.md](operator-design.md)) is the engine for these tasks; the appliance adds the console and admin page on top.

## Open questions

1. Is SLE Micro acceptable to customers' security teams, or must Ubuntu (or RHEL) be the default?
2. Licensing of RKE2 / SLE Micro in a redistributed appliance: commercial terms with SUSE to confirm.
3. Who patches the OS between Arcus releases: monthly OS-only bundles, or the customer's own patching?
4. Does any target customer require FIPS mode? (RKE2 supports it; the images would need a FIPS build.)

## Estimate

Packer templates and console wizard: 4–6 weeks; admin page and update bundles: 4 weeks; test plan A-1…A-8 on three hypervisors: 2 weeks.
