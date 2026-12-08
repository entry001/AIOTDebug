// media-engine：一路 RTSP/RTMP 一个进程。stdout 只写一行
//   ready 127.0.0.1:<port>
// 启动参数：--url、--transport tcp|udp，可选 --b-frames。
// 之后只走本机 WebSocket。
//
// 文本帧是 JSON，kind 为 signal、stats、codec、error、decoder。
// 渲染进程可发送 {"kind":"requestKeyFrame"}。
//
// 二进制帧是 28 字节小端小头加 Annex-B：
//   u32 magic = 0x31424E41
//   u8  version = 1
//   u8  codec：1 = H.264，2 = H.265，0 = 其他
//   u8  flags：bit0 关键帧，bit1 参数集变化
//   u8  reserved = 0
//   i64 pts 微秒，无时间戳时为 INT64_MIN
//   i64 dts 微秒
//   u32 payload 字节数

#include <winsock2.h>
#include <ws2tcpip.h>
#include <bcrypt.h>
#include <wincrypt.h>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavcodec/bsf.h>
#include <libavformat/avformat.h>
#include <libavutil/avutil.h>
#include <libavutil/error.h>
}

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

static std::atomic<int> g_rtp_loss{0};
static std::atomic<bool> g_running{true};
static std::mutex g_send_mu;
static std::mutex g_log_mu;
static std::vector<std::string> g_logs;

static std::string av_error(int err) {
  char buf[AV_ERROR_MAX_STRING_SIZE] = {};
  av_strerror(err, buf, sizeof(buf));
  return buf;
}

static std::string json_escape(const std::string& in) {
  std::string out;
  out.reserve(in.size());
  for (unsigned char c : in) {
    if (c == '"' || c == '\\') {
      out.push_back('\\');
      out.push_back(static_cast<char>(c));
    } else if (c == '\n' || c == '\r') {
      out += "\\n";
    } else if (c < 0x20) {
      continue;
    } else {
      out.push_back(static_cast<char>(c));
    }
  }
  return out;
}

static void push_log(std::string line) {
  while (!line.empty() && (line.back() == '\n' || line.back() == '\r')) line.pop_back();
  if (line.empty()) return;
  std::lock_guard<std::mutex> lock(g_log_mu);
  if (g_logs.size() >= 32) g_logs.erase(g_logs.begin());
  g_logs.push_back(std::move(line));
}

static void ffmpeg_log(void*, int level, const char* fmt, va_list args) {
  char buf[768];
  vsnprintf(buf, sizeof(buf), fmt, args);
  std::string line(buf);
  std::string lower = line;
  for (char& c : lower) {
    if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
  }
  const auto miss = lower.find("miss");
  if (miss != std::string::npos) {
    int count = 1;
    const char* p = lower.c_str() + miss;
    while (*p && (*p < '0' || *p > '9')) ++p;
    if (*p) count = std::atoi(p);
    if (count < 1) count = 1;
    g_rtp_loss.fetch_add(count);
  }
  if (level <= AV_LOG_INFO) push_log(line);
}

static bool send_all(SOCKET sock, const uint8_t* data, size_t len) {
  size_t sent = 0;
  while (sent < len) {
    const int n = send(sock, reinterpret_cast<const char*>(data + sent), static_cast<int>(len - sent), 0);
    if (n <= 0) return false;
    sent += static_cast<size_t>(n);
  }
  return true;
}

static bool recv_full(SOCKET sock, uint8_t* data, size_t len) {
  size_t got = 0;
  while (got < len) {
    const int n = recv(sock, reinterpret_cast<char*>(data + got), static_cast<int>(len - got), 0);
    if (n <= 0) return false;
    got += static_cast<size_t>(n);
  }
  return true;
}

static bool send_ws(SOCKET sock, uint8_t opcode, const uint8_t* data, size_t len) {
  std::lock_guard<std::mutex> lock(g_send_mu);
  uint8_t hdr[10];
  hdr[0] = static_cast<uint8_t>(0x80 | opcode);
  size_t hlen = 2;
  if (len < 126) {
    hdr[1] = static_cast<uint8_t>(len);
  } else if (len <= 65535) {
    hdr[1] = 126;
    hdr[2] = static_cast<uint8_t>((len >> 8) & 0xff);
    hdr[3] = static_cast<uint8_t>(len & 0xff);
    hlen = 4;
  } else {
    hdr[1] = 127;
    for (int i = 0; i < 8; ++i) hdr[2 + i] = static_cast<uint8_t>((len >> (56 - 8 * i)) & 0xff);
    hlen = 10;
  }
  return send_all(sock, hdr, hlen) && send_all(sock, data, len);
}

static bool send_text(SOCKET sock, const std::string& text) {
  return send_ws(sock, 0x1, reinterpret_cast<const uint8_t*>(text.data()), text.size());
}

static std::string ws_accept_key(const std::string& key) {
  const std::string input = key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  BCRYPT_ALG_HANDLE alg = nullptr;
  if (BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA1_ALGORITHM, nullptr, 0) != 0) return {};
  uint8_t hash[20];
  const NTSTATUS status = BCryptHash(
      alg, nullptr, 0, reinterpret_cast<PUCHAR>(const_cast<char*>(input.data())), static_cast<ULONG>(input.size()), hash, sizeof(hash));
  BCryptCloseAlgorithmProvider(alg, 0);
  if (status != 0) return {};
  DWORD out_len = 0;
  CryptBinaryToStringA(hash, sizeof(hash), CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, nullptr, &out_len);
  std::string out(out_len, '\0');
  CryptBinaryToStringA(hash, sizeof(hash), CRYPT_STRING_BASE64 | CRYPT_STRING_NOCRLF, out.data(), &out_len);
  while (!out.empty() && (out.back() == '\0' || out.back() == '\r' || out.back() == '\n')) out.pop_back();
  return out;
}

static bool handshake(SOCKET client) {
  std::string req;
  char tmp[1024];
  while (req.find("\r\n\r\n") == std::string::npos && req.size() < 8192) {
    const int n = recv(client, tmp, sizeof(tmp), 0);
    if (n <= 0) return false;
    req.append(tmp, tmp + n);
  }
  const auto pos = req.find("Sec-WebSocket-Key:");
  if (pos == std::string::npos) return false;
  auto end = req.find("\r\n", pos);
  std::string key = req.substr(pos + 18, end - (pos + 18));
  while (!key.empty() && key.front() == ' ') key.erase(key.begin());
  const std::string accept = ws_accept_key(key);
  if (accept.empty()) return false;
  const std::string response = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " +
                               accept + "\r\n\r\n";
  return send_all(client, reinterpret_cast<const uint8_t*>(response.data()), response.size());
}

static void reader_thread(SOCKET client) {
  while (g_running.load()) {
    uint8_t hdr[2];
    if (!recv_full(client, hdr, 2)) break;
    uint64_t len = hdr[1] & 0x7f;
    if (len == 126) {
      uint8_t ext[2];
      if (!recv_full(client, ext, 2)) break;
      len = (static_cast<uint64_t>(ext[0]) << 8) | ext[1];
    } else if (len == 127) {
      uint8_t ext[8];
      if (!recv_full(client, ext, 8)) break;
      len = 0;
      for (uint8_t b : ext) len = (len << 8) | b;
    }
    if ((hdr[1] & 0x80) == 0 || len > 1024 * 1024) break;
    uint8_t mask[4];
    if (!recv_full(client, mask, 4)) break;
    std::vector<uint8_t> payload(static_cast<size_t>(len));
    if (len > 0 && !recv_full(client, payload.data(), payload.size())) break;
    for (size_t i = 0; i < payload.size(); ++i) payload[i] ^= mask[i % 4];
    const uint8_t opcode = hdr[0] & 0x0f;
    if (opcode == 0x8) break;
    if (opcode == 0x9) {
      send_ws(client, 0xA, payload.data(), payload.size());
      continue;
    }
    if (opcode == 0x1) {
      const std::string text(payload.begin(), payload.end());
      if (text.find("requestKeyFrame") != std::string::npos) {
        send_text(client, "{\"kind\":\"signal\",\"text\":\"已收到关键帧请求。解复用不会改写码流，关键帧仍由源端决定。\"}");
      }
    }
  }
  g_running.store(false);
}

static bool local_peer(SOCKET client) {
  sockaddr_in addr{};
  int len = sizeof(addr);
  if (getpeername(client, reinterpret_cast<sockaddr*>(&addr), &len) != 0) return false;
  return addr.sin_addr.s_addr == htonl(INADDR_LOOPBACK);
}

static uint64_t fnv_mix(uint64_t hash, const uint8_t* data, size_t len) {
  for (size_t i = 0; i < len; ++i) {
    hash ^= data[i];
    hash *= 1099511628211ull;
  }
  return hash;
}

static uint64_t param_hash(const uint8_t* data, size_t len, int codec) {
  uint64_t hash = 14695981039346656037ull;
  size_t i = 0;
  bool any = false;
  while (i + 3 < len) {
    size_t start = std::string::npos;
    size_t nal = 0;
    if (data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 1) {
      start = i;
      nal = i + 3;
    } else if (i + 4 < len && data[i] == 0 && data[i + 1] == 0 && data[i + 2] == 0 && data[i + 3] == 1) {
      start = i;
      nal = i + 4;
    }
    if (start == std::string::npos) {
      ++i;
      continue;
    }
    size_t next = nal;
    while (next + 2 < len) {
      if (data[next] == 0 && data[next + 1] == 0 && (data[next + 2] == 1 || (next + 3 < len && data[next + 2] == 0 && data[next + 3] == 1))) break;
      ++next;
    }
    if (next + 2 >= len) next = len;
    if (nal < len) {
      const uint8_t header = data[nal];
      const int type = codec == 2 ? ((header >> 1) & 0x3f) : (header & 0x1f);
      const bool param = codec == 2 ? (type == 32 || type == 33 || type == 34) : (type == 7 || type == 8);
      if (param) {
        hash = fnv_mix(hash, data + nal, next - nal);
        any = true;
      }
    }
    i = next;
  }
  return any ? hash : 0;
}

static int64_t to_us(int64_t ts, AVRational tb) {
  if (ts == AV_NOPTS_VALUE) return INT64_MIN;
  return av_rescale_q(ts, tb, AVRational{1, 1000000});
}

static const char* arg_value(int argc, char** argv, const char* name) {
  for (int i = 1; i + 1 < argc; ++i) {
    if (std::strcmp(argv[i], name) == 0) return argv[i + 1];
  }
  return nullptr;
}

static bool has_flag(int argc, char** argv, const char* name) {
  for (int i = 1; i < argc; ++i) {
    if (std::strcmp(argv[i], name) == 0) return true;
  }
  return false;
}

int main(int argc, char** argv) {
  const char* url = arg_value(argc, argv, "--url");
  const char* transport = arg_value(argc, argv, "--transport");
  const bool allow_bframes = has_flag(argc, argv, "--b-frames");
  if (!url || !url[0]) {
    std::fprintf(stderr, "用法：media-engine --url <rtsp或rtmp地址> [--transport tcp|udp] [--b-frames]\n");
    return 2;
  }
  if (!transport || !transport[0]) transport = "tcp";

  av_log_set_callback(ffmpeg_log);
  avformat_network_init();

  AVFormatContext* fmt = nullptr;
  AVDictionary* opts = nullptr;
  av_dict_set(&opts, "rtsp_transport", transport, 0);
  av_dict_set(&opts, "fflags", "nobuffer", 0);
  // 默认低延迟。--b-frames 时保留重排，不设置 low_delay 和 reorder_queue_size=0。
  if (!allow_bframes) av_dict_set(&opts, "flags", "low_delay", 0);
  av_dict_set(&opts, "probesize", "32768", 0);
  av_dict_set(&opts, "analyzeduration", "500000", 0);
  av_dict_set(&opts, "max_delay", "0", 0);
  if (!allow_bframes) av_dict_set(&opts, "reorder_queue_size", "0", 0);
  av_dict_set(&opts, "rw_timeout", "8000000", 0);
  int err = avformat_open_input(&fmt, url, nullptr, &opts);
  av_dict_free(&opts);
  if (err < 0) {
    std::fprintf(stderr, "打开输入失败：%s\n", av_error(err).c_str());
    return 1;
  }
  fmt->flags |= AVFMT_FLAG_NOBUFFER;
  err = avformat_find_stream_info(fmt, nullptr);
  if (err < 0) {
    std::fprintf(stderr, "读取流信息失败：%s\n", av_error(err).c_str());
    avformat_close_input(&fmt);
    return 1;
  }
  const int video_index = av_find_best_stream(fmt, AVMEDIA_TYPE_VIDEO, -1, -1, nullptr, 0);
  if (video_index < 0) {
    std::fprintf(stderr, "没有视频流\n");
    avformat_close_input(&fmt);
    return 1;
  }
  for (unsigned i = 0; i < fmt->nb_streams; ++i) {
    if (static_cast<int>(i) != video_index) fmt->streams[i]->discard = AVDISCARD_ALL;
  }
  AVStream* stream = fmt->streams[video_index];
  const AVCodecID codec_id = stream->codecpar->codec_id;
  const char* bsf_name = nullptr;
  uint8_t codec_byte = 0;
  const char* codec_name = "other";
  if (codec_id == AV_CODEC_ID_H264) {
    bsf_name = "h264_mp4toannexb";
    codec_byte = 1;
    codec_name = "h264";
  } else if (codec_id == AV_CODEC_ID_HEVC) {
    bsf_name = "hevc_mp4toannexb";
    codec_byte = 2;
    codec_name = "h265";
  } else {
    std::fprintf(stderr, "只接受 H.264 或 H.265，当前是 %s\n", avcodec_get_name(codec_id));
    avformat_close_input(&fmt);
    return 1;
  }

  const AVBitStreamFilter* filter = av_bsf_get_by_name(bsf_name);
  AVBSFContext* bsf = nullptr;
  if (!filter || av_bsf_alloc(filter, &bsf) < 0 || avcodec_parameters_copy(bsf->par_in, stream->codecpar) < 0) {
    std::fprintf(stderr, "无法准备 Annex-B 转换\n");
    avformat_close_input(&fmt);
    return 1;
  }
  bsf->time_base_in = stream->time_base;
  if (av_bsf_init(bsf) < 0) {
    std::fprintf(stderr, "Annex-B 转换初始化失败\n");
    av_bsf_free(&bsf);
    avformat_close_input(&fmt);
    return 1;
  }

  WSADATA wsa;
  if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
    std::fprintf(stderr, "网络初始化失败\n");
    return 1;
  }
  SOCKET listen_sock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
  sockaddr_in addr{};
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  addr.sin_port = 0;
  if (listen_sock == INVALID_SOCKET || bind(listen_sock, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 || listen(listen_sock, 1) != 0) {
    std::fprintf(stderr, "监听 127.0.0.1 失败\n");
    return 1;
  }
  int addr_len = sizeof(addr);
  getsockname(listen_sock, reinterpret_cast<sockaddr*>(&addr), &addr_len);
  const int port = ntohs(addr.sin_port);
  std::printf("ready 127.0.0.1:%d\n", port);
  std::fflush(stdout);

  SOCKET client = accept(listen_sock, nullptr, nullptr);
  closesocket(listen_sock);
  if (client == INVALID_SOCKET || !local_peer(client)) {
    std::fprintf(stderr, "只接受本机连接\n");
    return 1;
  }
  BOOL nodelay = TRUE;
  setsockopt(client, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<char*>(&nodelay), sizeof(nodelay));
  if (!handshake(client)) {
    std::fprintf(stderr, "WebSocket 握手失败\n");
    return 1;
  }
  std::thread reader(reader_thread, client);

  const std::string codec_msg = std::string("{\"kind\":\"codec\",\"name\":\"") + codec_name + "\",\"changed\":false}";
  send_text(client, codec_msg);

  AVPacket* incoming = av_packet_alloc();
  AVPacket* annexb = av_packet_alloc();
  uint64_t seen_hash = 0;
  bool have_hash = false;
  int frames_since_key = 0;
  int gop_size = 0;
  int64_t last_key_pts = INT64_MIN;
  int64_t key_interval_us = 0;
  int64_t last_pts = INT64_MIN;
  int64_t last_dts = INT64_MIN;
  size_t bytes_window = 0;
  int frames_window = 0;
  DWORD window_start = GetTickCount();

  while (g_running.load()) {
    err = av_read_frame(fmt, incoming);
    if (err < 0) {
      send_text(client, "{\"kind\":\"error\",\"text\":\"" + json_escape(av_error(err)) + "\"}");
      break;
    }
    if (incoming->stream_index != video_index) {
      av_packet_unref(incoming);
      continue;
    }
    err = av_bsf_send_packet(bsf, incoming);
    if (err < 0) {
      send_text(client, "{\"kind\":\"error\",\"text\":\"" + json_escape(av_error(err)) + "\"}");
      break;
    }
    while ((err = av_bsf_receive_packet(bsf, annexb)) >= 0) {
      const bool key = (annexb->flags & AV_PKT_FLAG_KEY) != 0;
      const uint64_t hash = param_hash(annexb->data, static_cast<size_t>(annexb->size), codec_byte);
      bool changed = false;
      if (hash != 0) {
        changed = !have_hash || hash != seen_hash;
        seen_hash = hash;
        have_hash = true;
      }
      if (key) {
        if (frames_since_key > 0) gop_size = frames_since_key;
        frames_since_key = 0;
      }
      frames_since_key += 1;
      const int64_t pts = to_us(annexb->pts, bsf->time_base_out.num ? bsf->time_base_out : stream->time_base);
      const int64_t dts = to_us(annexb->dts, bsf->time_base_out.num ? bsf->time_base_out : stream->time_base);
      if (key && pts != INT64_MIN) {
        if (last_key_pts != INT64_MIN && pts >= last_key_pts) key_interval_us = pts - last_key_pts;
        last_key_pts = pts;
      }
      last_pts = pts;
      last_dts = dts;

      uint8_t flags = 0;
      if (key) flags |= 0x1;
      if (changed) flags |= 0x2;
      const uint32_t payload = static_cast<uint32_t>(annexb->size);
      std::vector<uint8_t> frame(28 + static_cast<size_t>(payload));
      const uint32_t magic = 0x31424E41u;
      std::memcpy(frame.data(), &magic, 4);
      frame[4] = 1;
      frame[5] = codec_byte;
      frame[6] = flags;
      std::memcpy(frame.data() + 8, &pts, 8);
      std::memcpy(frame.data() + 16, &dts, 8);
      std::memcpy(frame.data() + 24, &payload, 4);
      if (payload > 0) std::memcpy(frame.data() + 28, annexb->data, payload);
      if (!send_ws(client, 0x2, frame.data(), frame.size())) {
        g_running.store(false);
        av_packet_unref(annexb);
        break;
      }
      if (changed) {
        send_text(client, std::string("{\"kind\":\"codec\",\"name\":\"") + codec_name + "\",\"changed\":true}");
      }
      bytes_window += static_cast<size_t>(annexb->size);
      frames_window += 1;
      av_packet_unref(annexb);
    }
    if (!g_running.load()) break;

    std::vector<std::string> logs;
    {
      std::lock_guard<std::mutex> lock(g_log_mu);
      logs.swap(g_logs);
    }
    for (const std::string& line : logs) {
      const char* kind = (line.find("RTP") != std::string::npos || line.find("miss") != std::string::npos) ? "signal" : "decoder";
      send_text(client, std::string("{\"kind\":\"") + kind + "\",\"text\":\"" + json_escape(line) + "\"}");
    }
    const DWORD now = GetTickCount();
    if (now - window_start >= 500) {
      const double seconds = (now - window_start) / 1000.0;
      const int fps = seconds > 0 ? static_cast<int>(frames_window / seconds + 0.5) : 0;
      const int bitrate = seconds > 0 ? static_cast<int>(bytes_window * 8 / seconds) : 0;
      char stats[320];
      std::snprintf(
          stats, sizeof(stats),
          "{\"kind\":\"stats\",\"fps\":%d,\"bitrate\":%d,\"gopSize\":%d,\"keyframeIntervalMs\":%lld,\"pts\":%lld,\"dts\":%lld,\"rtpLoss\":%d,\"jitterMs\":0}",
          fps, bitrate, gop_size, static_cast<long long>(key_interval_us / 1000), static_cast<long long>(last_pts == INT64_MIN ? 0 : last_pts),
          static_cast<long long>(last_dts == INT64_MIN ? 0 : last_dts), g_rtp_loss.load());
      send_text(client, stats);
      bytes_window = 0;
      frames_window = 0;
      window_start = now;
    }
  }

  const uint8_t close_payload[2] = {0x03, 0xe8};
  send_ws(client, 0x8, close_payload, sizeof(close_payload));
  // 发送方向先留着，读线程还能回答已经到达的关键帧请求。对端不关时再由看门狗关闭套接字，阻塞中的 recv 才会返回。
  std::mutex close_mu;
  bool closed = false;
  auto close_once = [&] {
    std::lock_guard<std::mutex> lock(close_mu);
    if (closed) return;
    closed = true;
    closesocket(client);
  };
  std::atomic<bool> reader_done{false};
  std::thread watchdog([&] {
    for (int i = 0; i < 200 && !reader_done.load(); ++i) Sleep(10);
    if (!reader_done.load()) close_once();
  });
  if (reader.joinable()) reader.join();
  reader_done.store(true);
  watchdog.join();
  close_once();
  av_packet_free(&incoming);
  av_packet_free(&annexb);
  av_bsf_free(&bsf);
  avformat_close_input(&fmt);
  avformat_network_deinit();
  WSACleanup();
  return 0;
}
