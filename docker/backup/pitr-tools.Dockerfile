# The backup image plus mysqlbinlog, for point-in-time restore only (BKP-01).
# The official MySQL 8.4 image carries mysqld, mysql and mysqldump but not
# mysqlbinlog, and the full client package conflicts with its files through
# the package manager. This installs MySQL's own signed client package of the
# same version over them with rpm, after checking its signature against the
# MySQL key the image already holds. Same version, so the overwritten client
# files are equivalent; the image is used for restores only. Built on the
# server when a restore needs it, never pushed:
#
#   docker build -f docker/backup/pitr-tools.Dockerfile \
#     --build-arg MYSQL_IMAGE=mysql:8.4.13 -t arcus-pitr-tools docker/backup
#
# deploy/dr/pitr-restore.sh does this itself.
ARG MYSQL_IMAGE=mysql:8.4.13
FROM ${MYSQL_IMAGE}
RUN set -eux; \
    rpm --import /etc/pki/rpm-gpg/RPM-GPG-KEY-mysql; \
    v=$(rpm -q --qf '%{VERSION}' mysql-community-server-minimal); \
    base=https://repo.mysql.com/yum/mysql-8.4-community/el/9/x86_64; \
    cd /tmp; \
    curl -fsSLO "$base/mysql-community-client-$v.1-1.el9.x86_64.rpm" \
      || curl -fsSLO "$base/mysql-community-client-$v-1.el9.x86_64.rpm"; \
    rpm -K mysql-community-client-*.rpm | grep -q 'digests signatures OK'; \
    rpm -i --nodeps --replacefiles mysql-community-client-*.rpm; \
    rm -f /tmp/*.rpm; \
    mysqlbinlog --version; mysql --version
