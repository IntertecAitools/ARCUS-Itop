{{/* Refuses values that would install a broken product. Included by configmap.yaml. */}}
{{- define "arcus.validate" -}}
{{- if not (hasPrefix "https://" .Values.publicUrl) -}}
{{- fail "publicUrl must start with https:// (the session cookie is Secure)" -}}
{{- end -}}
{{- if not .Values.existingSecret -}}
{{- $s := .Values.secrets -}}
{{- range $k := list "serviceAccountPassword" "sessionSecret" "sessionDbPassword" "engineDbPassword" "engineAdminPassword" -}}
{{- if not (index $s $k) -}}
{{- fail (printf "secrets.%s is required (or set existingSecret to a Secret you manage)" $k) -}}
{{- end -}}
{{- end -}}
{{- if and .Values.database.bundled (not $s.databaseRootPassword) -}}
{{- fail "secrets.databaseRootPassword is required with the bundled database" -}}
{{- end -}}
{{- if lt (len $s.sessionSecret) 32 -}}
{{- fail "secrets.sessionSecret must be at least 32 characters" -}}
{{- end -}}
{{- end -}}
{{- if .Values.worker.enabled -}}
{{- $max := int .Values.worker.replicaCount -}}
{{- if .Values.worker.autoscaling.enabled -}}{{- $max = int .Values.worker.autoscaling.maxReplicas -}}{{- end -}}
{{- if and (gt $max 1) (not .Values.worker.allowParallel) -}}
{{- fail "worker: more than one replica would run every scheduled job twice; keep 1 (or set worker.allowParallel once the jobs are leader-elected)" -}}
{{- end -}}
{{- end -}}
{{- $engineMax := int .Values.engine.replicaCount -}}
{{- if .Values.engine.autoscaling.enabled -}}{{- $engineMax = int .Values.engine.autoscaling.maxReplicas -}}{{- end -}}
{{- if and (gt $engineMax 1) (ne .Values.engine.persistence.accessMode "ReadWriteMany") (not .Values.engine.persistence.existingClaim) -}}
{{- fail "engine: more than one replica needs engine.persistence.accessMode ReadWriteMany (the pods share one volume)" -}}
{{- end -}}
{{- end -}}
