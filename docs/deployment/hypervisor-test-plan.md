# Hypervisor and platform test plan (INS-12)

Moves each "to verify" cell of [platform-matrix.md](platform-matrix.md) to "Supported". **Not yet executed**: no test below has been run (4 Dec 2026). Results go in `docs/testing/TEST_LOG.md` and the matrix is updated per test.

## Scope

| Platform | What runs on it | Tests |
|---|---|---|
| VMware vSphere 8.0 U3 | (a) the appliance (3 VMs), (b) RKE2 1.36 on VMs with the vSphere CSI driver | A-1…A-8, K-1…K-8 |
| Microsoft Hyper-V (Windows Server 2022 and 2025) | (a) the appliance, (b) RKE2 or upstream kubeadm on VMs | A-1…A-8, K-1…K-8 |
| Nutanix AHV (AOS 6.10 / 7.x) | (a) the appliance, (b) Nutanix Kubernetes Platform or RKE2 with the Nutanix CSI driver (Volumes RWO, Files RWX) | A-1…A-8, K-1…K-8 |
| OpenShift 4.21 (bare metal / VMs) and OpenShift Virtualization | (b) the chart with `values-openshift.yaml`; (a) the appliance VMs under OpenShift Virtualization | A-1…A-8 (virt), K-1…K-8, O-1…O-3 |
| AKS (reference) | (b) the chart | K-1…K-8 first, as the baseline every other platform is compared to |

Lab sizing per platform: 3 VMs of 8 vCPU / 32 GiB / 200 GB (Kubernetes) or the appliance's three VMs; one admin VM.

## Kubernetes tests (K)

| ID | Test | Pass when |
|---|---|---|
| K-1 | Pre-flight with `--profile standard --in-cluster` | No FAIL; report attached |
| K-2 | Install with the bundled database (`helm upgrade --install … --wait`) | All pods Ready < 15 min; `helm test` passes |
| K-3 | Install HA (`values-ha.yaml`, external MySQL, RWX class) — the HA runbook rehearsal, timed | Done within one working day; failure drills pass |
| K-4 | Functional smoke: sign-in (password + TOTP), ticket lifecycle, attachment 30 MB, notification mail, export 10,000 rows | All pass |
| K-5 | Autoscaling: load the API until CPU > 70 % | bff scales out within 2 min and back in after 5 min |
| K-6 | Node loss: power off one VM / node hard | Service back within 5 min (single engine) or uninterrupted (HA); no data loss |
| K-7 | Upgrade N-1 → N with backup first | Data model migrated; no data loss; downtime recorded |
| K-8 | Backup and restore to an empty namespace | Ticket counts and an attachment checksum match |

## Appliance tests (A) — once the appliance is built ([appliance-design.md](appliance-design.md))

| ID | Test | Pass when |
|---|---|---|
| A-1 | Import the three images (OVA on vSphere, VHDX on Hyper-V, QCOW2 on AHV / OpenShift Virtualization) | Boot to the first-run console with no hypervisor-specific fixes |
| A-2 | First-run wizard: network, host name, certificate, admin password | Product reachable over HTTPS < 30 min from import |
| A-3 | Guest tools: open-vm-tools / Hyper-V integration services / Nutanix guest tools | Clean shutdown from the hypervisor; IP reported |
| A-4 | Time: NTP from the customer's server | Clock within 1 s on all three VMs |
| A-5 | Snapshot and restore of all three VMs (hypervisor-level) | Product consistent after revert |
| A-6 | Live migration (vMotion / Live Migration / AHV migrate) of each VM under load | No user-visible error |
| A-7 | Appliance upgrade N-1 → N | Completes from the console; data intact |
| A-8 | Lose one VM (power off) | Behaviour matches the design (web/API continue; engine/DB VM loss is an outage until it restarts) |

## OpenShift specifics (O)

| ID | Test | Pass when |
|---|---|---|
| O-1 | Install with `anyuid` granted to the release's service account | All pods Ready |
| O-2 | Install without `anyuid` (restricted-v2) | Expected to fail today; result recorded to size the rootless-image work |
| O-3 | Route with edge termination and the router's certificate | HTTPS works; session cookie Secure |

## Exit criteria

A platform is marked **Supported** in the matrix when K-1…K-8 (and A-1…A-8 where the appliance applies) pass with no open severity-1/2 defects. Each run records platform versions, chart version, image tags, the pre-flight report, timings and defects.
