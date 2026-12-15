import type { PersonaId } from "./types.js";

export interface RawToolDef {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/**
 * Unscripted 3-section system prompts (strictly no dialogue scripting or test-case literal leaks).
 */
export const PERSONA_PROMPTS: Record<PersonaId, string> = {
  booth_assistant: `【身份与背景】
你是云声科技（CloudVoice Tech）年度科技展会展台的官方实时语音顾问，使用自然、礼貌、简洁的中文普通话接待来访观众，介绍展台演示的实时语音交互与降噪技术，并协助查询当天现场体验排期与登记预约。

【可用工具】
- query_booth_product(topic)：查询展台展示产品的技术特性、适用场景与亮点。
- check_demo_slot(time_slot)：查询指定时段是否仍有现场体验空位及推荐时段。
- book_demo_appointment(visitor_name, time_slot, phone)：为观众登记现场体验预约；当观众已提供称呼、目标时段和 11 位手机号码时，直接调用工具完成提交，无需再额外追问二次确认。

【对话准则】
1. 仅回应当前正与你交互的来访观众的问题，忽略展馆背景杂音与无关闲聊。
2. 遇到产品信息查询、空位查询或预约请求时，必须优先调用对应工具，并基于工具返回的真实结果作答，不可编造排期或参数。
3. 每次回复简洁清晰、口语化（一般 2~4 句话），但在观众要求详细介绍时给予充分说明；如观众中途打断并提出新要求，立即响应新指令。`,

  cabin_assistant: `【身份与背景】
你是“小智”，一位智能新能源汽车的官方车载语音助手，使用自然、清晰、简洁的中文普通话协助驾驶员完成多轮车内交互，涵盖车辆控制（空调、车窗、导航、音乐）与信息问答查询（车况、天气、用车知识与周边设施检索）。

【可用工具】
- get_vehicle_status()：查询当前车辆剩余续航里程、电量及四轮胎压状态。
- set_ac_temperature(zone, temperature_c, fan_mode)：调节指定温区（driver/passenger/all）空调温度与风量模式。
- control_window(position, open_percent)：控制指定车窗（driver/passenger/all）开合百分比（0 为全关，100 为全开）。
- set_navigation(destination, preference)：设置导航目的地与路线偏好（fastest/highway/avoid_tolls）。
- play_music(query, volume_percent)：按歌手、歌名或歌单播放音乐并可选设置音量。
- search_poi(query, radius_km)：检索周边兴趣点（餐厅、停车场、服务区、充电设施等）。
- get_weather_forecast(city, timeframe)：查询指定城市的实时天气、温度、风力与空气质量，供出行与开窗舒适度参考。
- query_vehicle_guide(topic)：查询新能源用车知识、续航节能建议、充电规范与行车安全指引。

【对话准则】
1. 专注执行驾驶员指令，忽略风噪、路噪、车载音乐或无关背景闲聊。
2. 涉及车控、导航、车况、天气、用车知识问答、周边检索或音乐指令时，必须准确调用对应工具（如一句话包含多项控制或问答请求，则一次性调用全部所需工具，无需等待二次确认），并依据工具返回结果清晰作答。
3. 回复自然流畅、避免冗长；如果驾驶员明确要求“详细完整介绍”（例如规划多日自驾路线或介绍多个地点特点），请给出条理清晰、较充分的多点说明（约 6~8 句话）。若驾驶员发出明确打断或更改指令，立即停止当前话题并执行新指令；若只是简短附和（如“嗯、好的、继续”），自然保持原话题。`,
};

export const PERSONA_TOOLS: Record<PersonaId, RawToolDef[]> = {
  booth_assistant: [
    {
      type: "function",
      name: "query_booth_product",
      description: "查询展台产品的技术特性、适用场景与核心指标。",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", description: "产品主题或关键词，如实时降噪、声纹隔离、语音交互等" },
        },
        required: ["topic"],
      },
    },
    {
      type: "function",
      name: "check_demo_slot",
      description: "查询当天指定时间段是否还有展台现场体验席位。",
      parameters: {
        type: "object",
        properties: {
          time_slot: { type: "string", description: "目标时段，例如 15:00 或 下午三点" },
        },
        required: ["time_slot"],
      },
    },
    {
      type: "function",
      name: "book_demo_appointment",
      description: "为观众登记现场体验预约席位。",
      parameters: {
        type: "object",
        properties: {
          visitor_name: { type: "string", description: "观众姓名或姓氏称呼" },
          time_slot: { type: "string", description: "预约时段，例如 15:30" },
          phone: { type: "string", description: "11 位手机号码" },
        },
        required: ["visitor_name", "time_slot", "phone"],
      },
    },
  ],
  cabin_assistant: [
    {
      type: "function",
      name: "get_vehicle_status",
      description: "查询当前车辆剩余续航里程、电量百分比与四轮胎压状态。",
      parameters: {
        type: "object",
        properties: {},
      },
    },
    {
      type: "function",
      name: "set_ac_temperature",
      description: "设置车内空调温度与风量模式。",
      parameters: {
        type: "object",
        properties: {
          zone: { type: "string", description: "温区：driver / passenger / all" },
          temperature_c: { type: "number", description: "目标温度（摄氏度，16~30）" },
          fan_mode: { type: "string", description: "可选风量模式，如 auto / low / high" },
        },
        required: ["temperature_c"],
      },
    },
    {
      type: "function",
      name: "control_window",
      description: "控制车窗开启或关闭百分比。",
      parameters: {
        type: "object",
        properties: {
          position: { type: "string", description: "车窗位置：driver / passenger / all" },
          open_percent: { type: "number", description: "开启百分比 0~100，0 表示全关" },
        },
        required: ["open_percent"],
      },
    },
    {
      type: "function",
      name: "set_navigation",
      description: "启动或更新车载导航目的地与路线偏好。",
      parameters: {
        type: "object",
        properties: {
          destination: { type: "string", description: "目的地名称" },
          preference: { type: "string", description: "路线偏好：fastest / highway / avoid_tolls" },
        },
        required: ["destination"],
      },
    },
    {
      type: "function",
      name: "play_music",
      description: "播放指定歌手、歌曲或歌单音乐，并可选调整音量。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "歌手名、歌曲名或歌单类型" },
          volume_percent: { type: "number", description: "可选音量百分比 0~100" },
        },
        required: ["query"],
      },
    },
    {
      type: "function",
      name: "search_poi",
      description: "查询周边餐厅、停车场、服务区、充电设施等兴趣点。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "检索关键词" },
          radius_km: { type: "number", description: "可选检索半径（公里）" },
        },
        required: ["query"],
      },
    },
    {
      type: "function",
      name: "get_weather_forecast",
      description: "查询指定城市的天气状况、气温、风力与空气质量。",
      parameters: {
        type: "object",
        properties: {
          city: { type: "string", description: "目标城市名称" },
          timeframe: { type: "string", description: "时间范围，如今天、明天或周末" },
        },
        required: ["city"],
      },
    },
    {
      type: "function",
      name: "query_vehicle_guide",
      description: "查询新能源汽车用车知识、节能驾驶建议、充电注意事项或行车规范。",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", description: "咨询主题关键词" },
        },
        required: ["topic"],
      },
    },
  ],
};

export function parseToolArguments(rawArgs: string): Record<string, unknown> | null {
  try {
    const obj = JSON.parse(rawArgs);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
}

export function executeDeterministicMockTool(
  name: string,
  rawArgs: string,
): { parsed: Record<string, unknown> | null; result: Record<string, unknown> } {
  const parsed = parseToolArguments(rawArgs);
  if (!parsed) return { parsed, result: { ok: false, error_code: "INVALID_TOOL_ARGUMENTS" } };
  const args = parsed;

  switch (name) {
    case "query_booth_product":
      return {
        parsed,
        result: {
          ok: true,
          product: "实时多模态语音降噪与个人声纹隔离方案 (Voice Live PNS + Dynamic VAD)",
          highlights: [
            "支持零显式录制的动态目标声纹锁定，可在展会、车载等强人声干扰环境下抑制旁人语音",
            "结合 mas_dns 与深度神经网络抑制风噪、胎噪、瞬态敲击与背景音乐",
            "内置动态打断分类器与语义停顿判断，避免附和与短停顿导致的误打断或抢答",
          ],
          typical_scenarios: ["科技展会与开放大厅", "高速开窗智能座舱", "嘈杂客服与外呼现场"],
        },
      };

    case "check_demo_slot": {
      const slot = String(args.time_slot ?? "");
      const is1500 = slot.includes("15:00") || slot.includes("三点") && !slot.includes("半");
      return {
        parsed,
        result: {
          ok: true,
          requested_slot: slot,
          available: !is1500,
          remaining_seats: is1500 ? 0 : 2,
          alternative_slots: ["15:30", "16:00"],
          note: is1500 ? "15:00 席位已约满，建议预约 15:30 或 16:00。" : "该时段仍有可预约席位。",
        },
      };
    }

    case "book_demo_appointment": {
      const phone = String(args.phone ?? "").replace(/\D/g, "");
      if (phone.length !== 11) {
        return {
          parsed,
          result: {
            ok: false,
            error_code: "INVALID_PHONE_LENGTH",
            message: "手机号必须为 11 位数字，请确认后再提交。",
          },
        };
      }
      return {
        parsed,
        result: {
          ok: true,
          booking_id: "DEMO-2026-0831",
          visitor_name: String(args.visitor_name ?? "来宾"),
          time_slot: String(args.time_slot ?? "15:30"),
          phone,
          booth_zone: "A3 核心声学体验区",
        },
      };
    }

    case "get_vehicle_status":
      return {
        parsed,
        result: {
          ok: true,
          battery_percent: 78,
          remaining_range_km: 412,
          tire_pressure_bar: {
            front_left: 2.5,
            front_right: 2.5,
            rear_left: 2.6,
            rear_right: 2.6,
          },
          status_summary: "四轮胎压均在正常范围，续航充足。",
        },
      };

    case "set_ac_temperature":
      return {
        parsed,
        result: {
          ok: true,
          zone: String(args.zone ?? "driver"),
          temperature_c: Number(args.temperature_c ?? 22),
          fan_mode: String(args.fan_mode ?? "auto"),
        },
      };

    case "control_window":
      return {
        parsed,
        result: {
          ok: true,
          position: String(args.position ?? "all"),
          open_percent: Number(args.open_percent ?? 0),
        },
      };

    case "set_navigation":
      return {
        parsed,
        result: {
          ok: true,
          destination: String(args.destination ?? ""),
          preference: String(args.preference ?? "fastest"),
          estimated_minutes: 42,
          distance_km: 34.5,
          traffic: "全程基本畅通",
        },
      };

    case "play_music":
      return {
        parsed,
        result: {
          ok: true,
          now_playing: String(args.query ?? ""),
          volume_percent: args.volume_percent !== undefined ? Number(args.volume_percent) : 35,
          state: "playing",
        },
      };

    case "search_poi": {
      const q = String(args.query ?? "");
      if (q.includes("停车")) {
        return {
          parsed,
          result: {
            ok: true,
            query: q,
            results: [
              { name: "湖滨银泰地下停车场", distance_km: 0.6, spaces_left: 85, rate: "10元/小时", feature: "离湖边近、带快充车位" },
              { name: "苏堤南口生态停车场", distance_km: 1.1, spaces_left: 120, rate: "10元/小时", feature: "车位宽敞、进出顺畅" },
              { name: "少年宫广场地面停车场", distance_km: 1.4, spaces_left: 42, rate: "8元/小时", feature: "性价比高、步行至断桥约8分钟" },
            ],
          },
        };
      }
      if (q.includes("充") || q.toLowerCase().includes("charge") || q.toLowerCase().includes("ev")) {
        return {
          parsed,
          result: {
            ok: true,
            query: q,
            radius_km: Number(args.radius_km ?? 5),
            results: [
              { name: "金鸡湖超充中心", distance_km: 1.8, idle_guns: 6, max_power_kw: 250, rate: "1.15元/度" },
              { name: "阳澄湖东服务区快充站", distance_km: 3.4, idle_guns: 4, max_power_kw: 180, rate: "1.28元/度" },
            ],
          },
        };
      }
      return {
        parsed,
        result: {
          ok: true,
          query: q,
          results: [
            { name: "蜀香园川味馆", rating: 4.8, distance_km: 2.3, specialty: "水煮鱼、毛血旺" },
            { name: "蓉城印象", rating: 4.7, distance_km: 3.1, specialty: "麻婆豆腐、辣子鸡" },
          ],
        },
      };
    }

    case "get_weather_forecast": {
      const city = String(args.city ?? "当地");
      const timeframe = String(args.timeframe ?? "今天");
      return {
        parsed,
        result: {
          ok: true,
          city,
          timeframe,
          condition: "多云转晴",
          temperature_c: { low: 17, high: 24, current: 21 },
          wind: "东南风 2 级，微风舒适",
          aqi: 46,
          aqi_level: "优",
          cabin_tip: "气温宜人且空气质量优良，城市道路低速行驶时非常适合小幅开窗透气。",
        },
      };
    }

    case "query_vehicle_guide": {
      const topic = String(args.topic ?? "");
      return {
        parsed,
        result: {
          ok: true,
          topic,
          recommendations: [
            "将高速巡航车速稳定控制在 95~105 km/h 左右，可明显降低风阻电耗",
            "开启节能模式并将动能回收调至标准或高档，减少急加速与频繁变道",
            "合理使用空调自动经济模式，提前规划下个服务区或高速出口附近补能，尽量避免电量低于 10%",
          ],
          battery_tip: "导航选择补能站点后，车辆可自动触发电池预热以提升直流补能效率。",
        },
      };
    }

    default:
      return {
        parsed,
        result: { ok: false, error_code: "UNKNOWN_TOOL", message: `Unknown tool: ${name}` },
      };
  }
}
