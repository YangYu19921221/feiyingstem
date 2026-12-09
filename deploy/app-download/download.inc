# 学生端 App 安装包(2026-12-09): /download/ 指到 dist 外面的目录 /www/wwwroot/english-helper/download/,
# 前端整推 dist(rsync --delete)时不会被删。^~ 压过下面那条按扩展名缓存 30 天的正则。
# 服务器出口只有 12M,一个人下 50MB 能把带宽吃满、卡住正在上课的孩子,所以每条下载限 600KB/s(约 90 秒下完)
location ^~ /download/ {
    alias /www/wwwroot/english-helper/download/;
    index index.html;
    types {
        application/vnd.android.package-archive apk;
        text/html html;
        image/png png;
    }
    default_type application/octet-stream;
    add_header Cache-Control "no-cache";
    limit_rate_after 1m;
    limit_rate 600k;
}

# 热更新包(2026-12-10): 见 0.eh_wgt_limit.conf。比 /download/ 长,优先匹配
location ^~ /download/wgt/ {
    alias /www/wwwroot/english-helper/download/wgt/;
    default_type application/octet-stream;
    add_header Cache-Control "no-cache";
    limit_conn eh_wgt 4;
    limit_conn_status 503;
    limit_rate 200k;
}
