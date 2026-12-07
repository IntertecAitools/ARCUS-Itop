{{/* Names ------------------------------------------------------------------- */}}
{{- define "arcus.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "arcus.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/* "arcus.component" (dict "root" $ "name" "bff") -> <fullname>-bff */}}
{{- define "arcus.component" -}}
{{- printf "%s-%s" (include "arcus.fullname" .root) .name | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "arcus.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Labels: (dict "root" $ "name" "bff") ---------------------------------------- */}}
{{- define "arcus.selectorLabels" -}}
app.kubernetes.io/name: {{ include "arcus.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .name }}
{{- end -}}

{{- define "arcus.labels" -}}
helm.sh/chart: {{ include "arcus.chart" .root }}
{{ include "arcus.selectorLabels" . }}
app.kubernetes.io/part-of: arcus
app.kubernetes.io/version: {{ .root.Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
{{- end -}}

{{/* Images: (dict "root" $ "image" .Values.web.image) ------------------------------ */}}
{{- define "arcus.image" -}}
{{- $registry := "" -}}
{{- if or (not (hasKey .image "useGlobalRegistry")) .image.useGlobalRegistry -}}
{{- $registry = .root.Values.global.imageRegistry -}}
{{- end -}}
{{- printf "%s%s:%s" $registry .image.repository (default .root.Chart.AppVersion .image.tag | toString) -}}
{{- end -}}

{{- define "arcus.imageTag" -}}
{{- default .root.Chart.AppVersion .image.tag | toString -}}
{{- end -}}

{{- define "arcus.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "arcus.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "arcus.secretName" -}}
{{- default (include "arcus.fullname" .) .Values.existingSecret -}}
{{- end -}}

{{/* Env var from the Secret: (dict "root" $ "env" "ITOP_PASSWORD" "key" "service-account-password" "optional" false) */}}
{{- define "arcus.secretEnv" -}}
- name: {{ .env }}
  valueFrom:
    secretKeyRef:
      name: {{ include "arcus.secretName" .root }}
      key: {{ .key }}
      {{- if .optional }}
      optional: true
      {{- end }}
{{- end -}}

{{/* Where things are ----------------------------------------------------------- */}}
{{- define "arcus.publicHost" -}}
{{- $u := urlParse .Values.publicUrl -}}
{{- (split ":" $u.host)._0 -}}
{{- end -}}

{{- define "arcus.dbHost" -}}
{{- if .Values.database.bundled -}}
{{- include "arcus.component" (dict "root" . "name" "database") -}}
{{- else -}}
{{- required "database.external.host is required when database.bundled is false" .Values.database.external.host -}}
{{- end -}}
{{- end -}}

{{- define "arcus.dbPort" -}}
{{- if .Values.database.bundled -}}3306{{- else -}}{{ .Values.database.external.port }}{{- end -}}
{{- end -}}

{{/* Common pod settings: (dict "root" $ "c" .Values.web) --------------------------- */}}
{{- define "arcus.podScheduling" -}}
{{- $pc := default .root.Values.priorityClassName .c.priorityClassName -}}
{{- with $pc }}
priorityClassName: {{ . }}
{{- end }}
{{- with .c.nodeSelector }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .c.tolerations }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .c.affinity }}
affinity:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .c.topologySpreadConstraints }}
topologySpreadConstraints:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with .root.Values.global.imagePullSecrets }}
imagePullSecrets:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{- define "arcus.podAnnotations" -}}
{{- $a := merge (dict) (default (dict) .c.podAnnotations) (default (dict) .root.Values.podAnnotations) -}}
{{- if $a -}}{{- toYaml $a -}}{{- end -}}
{{- end -}}

{{- define "arcus.restrictedContainer" -}}
allowPrivilegeEscalation: false
capabilities:
  drop: ["ALL"]
{{- end -}}

{{/* HPA: (dict "root" $ "name" "bff" "c" .Values.bff "kind" "Deployment") ---------- */}}
{{- define "arcus.hpa" -}}
{{- if .c.autoscaling.enabled }}
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: {{ include "arcus.component" . }}
  labels:
    {{- include "arcus.labels" . | nindent 4 }}
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: {{ default "Deployment" .kind }}
    name: {{ include "arcus.component" . }}
  minReplicas: {{ .c.autoscaling.minReplicas }}
  maxReplicas: {{ .c.autoscaling.maxReplicas }}
  metrics:
    {{- with .c.autoscaling.targetCPUUtilizationPercentage }}
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: {{ . }}
    {{- end }}
    {{- with .c.autoscaling.targetMemoryUtilizationPercentage }}
    - type: Resource
      resource:
        name: memory
        target:
          type: Utilization
          averageUtilization: {{ . }}
    {{- end }}
  behavior:
    scaleDown:
      # Calm scale-down: sessions are in the database, but a pod in the middle of a
      # long export should get the chance to finish.
      stabilizationWindowSeconds: 300
{{- end }}
{{- end -}}

{{/* PDB, only when more than one pod can run: (dict "root" $ "name" "bff" "c" .Values.bff) */}}
{{- define "arcus.pdb" -}}
{{- $min := int .c.replicaCount -}}
{{- if .c.autoscaling.enabled -}}{{- $min = int .c.autoscaling.minReplicas -}}{{- end -}}
{{- if and .c.pdb.enabled (gt $min 1) }}
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: {{ include "arcus.component" . }}
  labels:
    {{- include "arcus.labels" . | nindent 4 }}
spec:
  minAvailable: {{ .c.pdb.minAvailable }}
  selector:
    matchLabels:
      {{- include "arcus.selectorLabels" . | nindent 6 }}
{{- end }}
{{- end -}}

{{/* replicas: omitted when an HPA owns the count */}}
{{- define "arcus.replicas" -}}
{{- if not .c.autoscaling.enabled }}
replicas: {{ .c.replicaCount }}
{{- end }}
{{- end -}}

{{/* NetworkPolicy peers: (dict "root" $ "names" (list "web")) */}}
{{- define "arcus.fromComponents" }}
{{- $root := .root }}
{{- range .names }}
- podSelector:
    matchLabels:
      {{- include "arcus.selectorLabels" (dict "root" $root "name" .) | nindent 6 }}
{{- end }}
{{- end }}

{{/* Outbound proxy and customer CA (ARC-15) ------------------------------------- */}}
{{- define "arcus.proxyOn" -}}
{{- if or .Values.outbound.proxy.http .Values.outbound.proxy.https -}}true{{- end -}}
{{- end -}}

{{- define "arcus.caOn" -}}
{{- if or .Values.outbound.caBundle.pem .Values.outbound.caBundle.existingConfigMap -}}true{{- end -}}
{{- end -}}

{{- define "arcus.caConfigMapName" -}}
{{- default (include "arcus.component" (dict "root" . "name" "ca-bundle")) .Values.outbound.caBundle.existingConfigMap -}}
{{- end -}}

{{/* Names that must never go through the proxy: the release's own services and the database. */}}
{{- define "arcus.noProxy" -}}
{{- $names := list "localhost" "127.0.0.1" "::1" ".svc" ".cluster.local" -}}
{{- range $c := list "web" "bff" "engine" "database" -}}
{{- $names = append $names (include "arcus.component" (dict "root" $ "name" $c)) -}}
{{- end -}}
{{- $names = append $names (include "arcus.dbHost" .) -}}
{{- with .Values.outbound.proxy.noProxy -}}{{- $names = append $names . -}}{{- end -}}
{{- join "," (uniq $names) -}}
{{- end -}}

{{/*
  Proxy and CA environment: (dict "root" $ "runtime" "node"|"php").
  node: Node 24 honours HTTP(S)_PROXY / NO_PROXY for fetch and the http/https
  modules only with NODE_USE_ENV_PROXY=1; NODE_EXTRA_CA_CERTS adds the
  customer's CAs to its built-in list. php: curl and OpenSSL read the lower-case
  variables and SSL_CERT_FILE / CURL_CA_BUNDLE (a bundle built at start from the
  image's CAs plus the customer's, see "arcus.caInit").
*/}}
{{- define "arcus.outboundEnv" -}}
{{- $root := .root -}}
{{- $o := $root.Values.outbound -}}
{{- if include "arcus.proxyOn" $root }}
{{- $np := include "arcus.noProxy" $root }}
{{- with $o.proxy.http }}
- { name: HTTP_PROXY, value: {{ . | quote }} }
- { name: http_proxy, value: {{ . | quote }} }
{{- end }}
{{- with (default $o.proxy.http $o.proxy.https) }}
- { name: HTTPS_PROXY, value: {{ . | quote }} }
- { name: https_proxy, value: {{ . | quote }} }
{{- end }}
- { name: NO_PROXY, value: {{ $np | quote }} }
- { name: no_proxy, value: {{ $np | quote }} }
{{- if eq .runtime "node" }}
- { name: NODE_USE_ENV_PROXY, value: "1" }
{{- end }}
{{- end }}
{{- if include "arcus.caOn" $root }}
{{- if eq .runtime "node" }}
- { name: NODE_EXTRA_CA_CERTS, value: "/etc/arcus/customer-ca/{{ $o.caBundle.key }}" }
{{- else }}
- { name: SSL_CERT_FILE, value: /etc/arcus/ca/ca-bundle.crt }
- { name: CURL_CA_BUNDLE, value: /etc/arcus/ca/ca-bundle.crt }
{{- end }}
{{- end }}
{{- end -}}

{{/* The customer's CA ConfigMap as a volume (and, for php, the built bundle). */}}
{{- define "arcus.caVolumes" -}}
{{- if include "arcus.caOn" .root }}
- name: customer-ca
  configMap:
    name: {{ include "arcus.caConfigMapName" .root }}
{{- if eq .runtime "php" }}
- name: ca-bundle
  emptyDir: { sizeLimit: 8Mi }
{{- end }}
{{- end }}
{{- end -}}

{{- define "arcus.caMounts" -}}
{{- if include "arcus.caOn" .root }}
{{- if eq .runtime "node" }}
- { name: customer-ca, mountPath: /etc/arcus/customer-ca, readOnly: true }
{{- else }}
- { name: ca-bundle, mountPath: /etc/arcus/ca, readOnly: true }
{{- end }}
{{- end }}
{{- end -}}

{{/* php: joins the image's CA list and the customer's into one file before the other containers start. (dict "root" $ "image" <image>) */}}
{{- define "arcus.caInit" -}}
{{- if include "arcus.caOn" .root }}
- name: ca-bundle
  image: {{ include "arcus.image" (dict "root" .root "image" .image) }}
  command: ["sh", "-c", "cat /etc/ssl/certs/ca-certificates.crt /customer-ca/* > /ca/ca-bundle.crt && grep -c 'BEGIN CERTIFICATE' /ca/ca-bundle.crt"]
  securityContext:
    {{- include "arcus.restrictedContainer" . | nindent 4 }}
    runAsNonRoot: true
    runAsUser: 33
    runAsGroup: 33
  resources:
    requests: { cpu: 10m, memory: 16Mi }
    limits: { cpu: 100m, memory: 64Mi }
  volumeMounts:
    - { name: customer-ca, mountPath: /customer-ca, readOnly: true }
    - { name: ca-bundle, mountPath: /ca }
{{- end }}
{{- end -}}
