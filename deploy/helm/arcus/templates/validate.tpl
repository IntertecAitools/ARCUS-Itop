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
{{- /* Both become engine accounts: the engine refuses weaker passwords, and its
  first-time setup would crash-loop on them instead of saying so here. */ -}}
{{- range $k := list "serviceAccountPassword" "engineAdminPassword" -}}
{{- $p := toString (index $s $k) -}}
{{- if not (and (ge (len $p) 12) (regexMatch "[A-Z]" $p) (regexMatch "[a-z]" $p) (regexMatch "[0-9]" $p) (regexMatch "[^A-Za-z0-9]" $p)) -}}
{{- fail (printf "secrets.%s must be at least 12 characters with upper case, lower case, a digit and a symbol (the engine's password policy)" $k) -}}
{{- end -}}
{{- end -}}
{{- if lt (len $s.sessionSecret) 32 -}}
{{- fail "secrets.sessionSecret must be at least 32 characters" -}}
{{- end -}}
{{- if and .Values.bff.mailRelay.enabled (lt (len $s.mailRelayPassword) 16) -}}
{{- fail "secrets.mailRelayPassword must be at least 16 characters with bff.mailRelay.enabled" -}}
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
{{- if not .Values.licence.acceptEula -}}
{{- fail "licence.acceptEula must be true: the End User Licence Agreement has to be accepted before installing (docs/deployment/kubernetes.md, Licence)" -}}
{{- end -}}
{{- if lt (len (trim .Values.licence.acceptedBy)) 3 -}}
{{- fail "licence.acceptedBy is required: the name and e-mail of the person who accepted the agreement" -}}
{{- end -}}
{{- if not (has .Values.licence.mode (list "enforce" "warn")) -}}
{{- fail "licence.mode must be enforce or warn" -}}
{{- end -}}
{{- end -}}
