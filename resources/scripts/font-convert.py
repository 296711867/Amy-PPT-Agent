#!/usr/bin/env python3
"""
Amy-PPT Lightweight Font Converter & Unicode-Range Subsetter Worker.

Single-command Python worker using fontTools + brotli:
- Reads a TTF / OTF / WOFF2 font and inspects OS/2.fsType embedding & subsetting flags
  (honors 0x0100 No Subsetting).
- Freezes Variable Font (fvar) axes cleanly to a static weight instance for universal
  Web & PPTX compatibility.
- Uses a bounded ProcessPoolExecutor (up to 4 workers) to parallelize unicode-range
  chunk subsetting + WOFF2 Brotli encoding (~3x faster on large CJK fonts).
- Always outputs pure ASCII JSON (`ensure_ascii=True`) to stdout so Windows cp936/GBK
  pipes can never trigger UnicodeEncodeError or mojibake.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import io
import json
import os
import sys
import tempfile
from typing import Dict, List, Sequence, Set, Tuple

from fontTools import subset as ft_subset
from fontTools.ttLib import TTFont

TIER1_CJK_CORE = (
    "的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实加量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指几九区强放决西被干做必战先回则任取据处队南给色光门即保治北造百规热领七海口东导器压志世金增争济阶油思术极交受联什认六共权收证改清己美再采转更单风切打白教速花带安场身车例真务具万每目至达走积示议声报斗完类八离华名确才科张信马节话米整空元况今集温传土许步群广石记需段研界拉林律叫且究观越织装影算低持音众书布复容儿须际商非验连断深难近矿千周委素技备半办青省列习响约支般史感劳便团往酸历市克何除消构府称太准精值号率族维划选标写存候毛亲快效斯院查江型眼王按格养易置派层片始却专状育厂京识适属圆包火住调满县局照参红细引听该铁价严"
    "龙飞首语读课校师评练讲演稿页稿版式视觉体验架构数据模型智能算法系统服务平台方案项目产品用户增长商业运营战略规划目标指标效率质量安全合规成本收益投资金融资本市场品牌营销客户渠道生态合作创新突破升级转型数字云端网络接口核心关键基础能力体系机制流程步骤阶段周期季度年度总结汇报复盘展望未来趋势洞察分析对比评估诊断优化改进提升降低覆盖聚焦深化推动落实推进打造构建赋能驱动协同联动融合贯通闭环生态链条价值场景应用落地实践案例示范标杆领航引擎底座矩阵全景蓝图路线里程碑行动计划清单要点摘要结论建议风险挑战机遇痛点难点重点亮点特点优势劣势差异竞争壁垒护城河增长曲线漏斗留存转化复购客单价毛利净利营收利润现金流资产负债估值融资上市并购股权激励组织人才团队文化绩效考核薪酬招聘培训晋升治理架构职责分工跨部门沟通反馈复盘会议纪要决议执行督办验收交付上线运维监控告警灾备容错高可用高并发低延迟弹性扩容微服务容器编排网格可观测链路日志追踪指标大盘看板仪表盘报表图表柱状折线饼图雷达散点漏斗甘特流程图时间轴矩阵象限金字塔漏斗卡"
    "片标签徽章按钮弹窗抽屉导航侧栏顶栏页脚页眉封面目录过渡致谢问答背景主题配色字体排版网格留白层次对齐间距对比节奏呼吸感质感精致专业极简现代商务科技金融政务教育医疗文化创意工业能源制造建筑交通物流零售消费餐饮文旅影视游戏体育健康环保低碳绿色双碳光伏风电储能电网算力芯片半导体传感机器人自动驾车新能源电池材料化工医药生物临床基因诊断康复护理医院诊所患者医生药物研发审批监管政策法规标准规范指南白皮书蓝皮书报告研究论文实验方法结果讨论文献引用摘要关键词引言背景假设验证样本统计显著性误差回归分类聚类神经网络深度学习大模型多模态推理训练微调对齐评测基准开源社区协议授权许可免费商用本地离线安全隐私加密认证权限审计合规风控防线预警应急响应预案演练恢复保障支撑赋能护航稳定可靠敏捷灵活高效精准透明公正公开公平规范严谨务实担当奉献初心使命愿景价值观共赢共享共创共建共治美好幸福生活城市乡村社区家庭个人学习成长思考探索发现创造表达记录分享交流连接世界中国北京上海广州深圳杭州成都南京武汉西安苏州重庆天津青岛宁波厦门长沙郑州合肥济南福州大连沈阳哈尔滨长春昆明贵阳南宁海口兰州银川西宁乌鲁木齐拉萨香港澳门台湾全球国际海外欧洲美洲亚洲非洲大洋洲"
    "一二三四五六七八九十百千万亿兆零壹贰叁肆伍陆柒捌玖拾甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥春夏秋冬东西南北中前后左右上下内外高低大小长短宽窄深浅轻重快慢早晚新旧好坏真假对错正反强弱优劣多寡增减升降涨跌盈亏胜负成败得失利弊因果主次轻重缓急难易繁简粗细浓淡明暗冷暖干湿软硬松紧虚实动静曲直方圆点线面体色光影声味形意神韵气势格局境界层次维度视角颗粒度精准度满意度活跃度渗透率覆盖率转化率留存率复购率完成率达成率准确率召回率命中率吞吐量延迟率错误率故障率可用率利用率饱和度置信度相关性显著性波动率增长率同比环比累计均值中位数峰值谷值区间阈值上限下限基准基线标尺刻度单位比例权重系数指数评分星级排名榜单梯队阵营板块赛道领域行业垂直细分头部腰部尾部蓝海红海存量增量变量常量未知已知确定不确定周期性季节性结构性系统性全局性局部性阶段性长期性短期性临时性常态化规范化标准化模块化组件化平台化生态化数字化智能化自动化网络化可视化移动化轻量化极简化个性化定制化精细化集约化规模化产业化商业化市场化国际化本土化多元化专业化职业化年轻化老龄化城镇化工业化信息化农业现代化高质量发展新质生产力"
    "请把将从向往跟同和与及并而但虽若如只要除非即使既然因为所以因此于是从而进而然而不过只是不仅而且或者还是既又越更最很太非常极其十分格外特别相当比较稍微略微几乎大概约莫左右上下前后以内以外之间之中之上之下之前之后以来以后曾经已经正在将要即将马上立刻赶紧尽快逐步逐渐渐渐慢慢缓缓悄悄默默轻轻紧紧牢牢稳稳妥妥好好仔细认真深入全面彻底严格坚决果断迅速及时有效切实稳步有序持续不断反复循环往复交替持续永恒瞬间片刻暂时长期短期定期不定期按时按期按质按量保质保量全力以赴精益求精脚踏实地循序渐进厚积薄发水到渠成事半功倍一目了然迎刃而解脱颖而出名列前茅遥遥领先独树一帜别具一格耳目一新相得益彰锦上添花雪中送炭画龙点睛举一反三触类旁通实事求是与时俱进开拓进取锐意创新攻坚克难砥砺前行不忘初心牢记使命凝心聚力携手共进互利共赢合作共赢共同发展繁荣昌盛"
)

RESTRICTED_EMBEDDING = 0x0002
NO_SUBSETTING = 0x0100
BITMAP_ONLY_EMBEDDING = 0x0200


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def format_unicode_range(codepoints: Sequence[int]) -> str:
    if not codepoints:
        return ""
    pts = sorted(set(codepoints))
    ranges: List[str] = []
    start = prev = pts[0]
    for cp in pts[1:]:
        if cp == prev + 1:
            prev = cp
        else:
            ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
            start = prev = cp
    ranges.append(f"U+{start:04X}" if start == prev else f"U+{start:04X}-{prev:04X}")
    return ", ".join(ranges)


def is_core_latin_or_punct(cp: int) -> bool:
    return (
        0x0000 <= cp <= 0x024F
        or 0x1E00 <= cp <= 0x1EFF
        or 0x2000 <= cp <= 0x206F
        or 0x20A0 <= cp <= 0x20CF
        or 0x2100 <= cp <= 0x218F
        or 0x2190 <= cp <= 0x22FF
        or 0x2500 <= cp <= 0x25FF
        or 0x3000 <= cp <= 0x303F
        or 0xFE30 <= cp <= 0xFE6F
        or 0xFF00 <= cp <= 0xFFEF
    )


def count_cjk_codepoints(cmap: Dict[int, str]) -> int:
    return sum(1 for cp in cmap if (0x4E00 <= cp <= 0x9FFF) or (0x3400 <= cp <= 0x4DBF))


def build_buckets(
    cmap: Dict[int, str], tier1_chunk_size: int = 380, rest_chunk_size: int = 1600
) -> List[List[int]]:
    all_cps = sorted(cmap.keys())
    assigned: Set[int] = set()
    buckets: List[List[int]] = []

    core = [cp for cp in all_cps if is_core_latin_or_punct(cp)]
    if core:
        buckets.append(core)
        assigned.update(core)

    tier1_ordered: List[int] = []
    seen_t1: Set[int] = set()
    for ch in TIER1_CJK_CORE:
        cp = ord(ch)
        if cp in cmap and cp not in assigned and cp not in seen_t1:
            tier1_ordered.append(cp)
            seen_t1.add(cp)
    for i in range(0, len(tier1_ordered), tier1_chunk_size):
        chunk = sorted(tier1_ordered[i : i + tier1_chunk_size])
        if chunk:
            buckets.append(chunk)
            assigned.update(chunk)

    rest_cjk = [cp for cp in all_cps if cp not in assigned and 0x4E00 <= cp <= 0x9FFF]
    for i in range(0, len(rest_cjk), rest_chunk_size):
        chunk = rest_cjk[i : i + rest_chunk_size]
        if chunk:
            buckets.append(chunk)
            assigned.update(chunk)

    tail = [cp for cp in all_cps if cp not in assigned]
    for i in range(0, len(tail), rest_chunk_size):
        chunk = tail[i : i + rest_chunk_size]
        if chunk:
            buckets.append(chunk)
            assigned.update(chunk)

    return buckets


def instantiate_variable_font_if_needed(font: TTFont, weight: int, style: str = "normal") -> Tuple[TTFont, bool]:
    if "fvar" not in font:
        return font, False
    from fontTools.varLib.instancer import instantiateVariableFont

    axis_limits: Dict[str, float] = {}
    for axis in font["fvar"].axes:
        if axis.axisTag == "wght":
            clamped = max(axis.minValue, min(axis.maxValue, float(weight)))
            axis_limits["wght"] = clamped
        elif axis.axisTag == "ital" and style == "italic":
            axis_limits["ital"] = float(axis.maxValue)
        elif axis.axisTag == "slnt" and style == "italic":
            axis_limits["slnt"] = float(axis.minValue)
        else:
            axis_limits[axis.axisTag] = float(axis.defaultValue)
    static_font = instantiateVariableFont(font, axis_limits, inplace=False)
    return static_font, True


def save_woff2_bytes(font: TTFont) -> bytes:
    buf = io.BytesIO()
    font.flavor = "woff2"
    font.save(buf)
    return buf.getvalue()


def _subset_chunk_worker(
    task: Tuple[int, List[int], str, str, str, int, str]
) -> Dict[str, object] | None:
    idx, bucket, source_path, output_dir, base_name, weight, style = task
    sub_options = ft_subset.Options()
    sub_options.flavor = "woff2"
    sub_options.layout_features = ["kern", "liga", "ccmp", "locl", "mark", "mkmk"]
    sub_options.name_IDs = ["*"]
    sub_options.hinting = False
    sub_options.notdef_outline = True
    sub_options.recalc_bounds = False
    sub_options.recalc_average_width = False
    sub_options.recalc_timestamp = False
    sub_options.drop_tables += ["DSIG", "hdmx", "VDMX", "LTSH"]

    with TTFont(source_path, lazy=True) as chunk_font:
        subsetter = ft_subset.Subsetter(options=sub_options)
        subsetter.populate(unicodes=bucket)
        subsetter.subset(chunk_font)

        chunk_cmap = chunk_font.getBestCmap() or {}
        actual_cps = [cp for cp in bucket if cp in chunk_cmap]
        if not actual_cps:
            return None

        out_buf = io.BytesIO()
        chunk_font.flavor = "woff2"
        chunk_font.save(out_buf)
        data = out_buf.getvalue()

    out_name = f"{base_name}-c{idx:03d}.woff2"
    out_path = os.path.join(output_dir, out_name)
    with open(out_path, "wb") as fh:
        fh.write(data)

    return {
        "idx": idx,
        "file": out_name,
        "weight": weight,
        "style": style,
        "format": "woff2",
        "size": len(data),
        "sha256": sha256_bytes(data),
        "unicodeRange": format_unicode_range(actual_cps),
    }


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="Amy-PPT font converter & subsetter")
    parser.add_argument("--input", required=True, help="Source TTF/OTF/WOFF2 file path")
    parser.add_argument("--output-dir", required=True, help="Output directory")
    parser.add_argument("--base-name", required=True, help="Sanitized base stem name")
    parser.add_argument("--mode", choices=["auto", "woff2", "unicode-split"], default="auto")
    parser.add_argument("--weight", type=int, default=400)
    parser.add_argument("--style", choices=["normal", "italic"], default="normal")
    parser.add_argument("--cjk-threshold-bytes", type=int, default=1500000)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()

    input_path = os.path.abspath(args.input)
    output_dir = os.path.abspath(args.output_dir)
    os.makedirs(output_dir, exist_ok=True)

    original_size = os.path.getsize(input_path)
    temp_static_path: str | None = None
    font: TTFont | None = None

    try:
        font = TTFont(input_path, lazy=True)
        os2 = font["OS/2"] if "OS/2" in font else None
        fs_type = int(getattr(os2, "fsType", 0)) if os2 is not None else 0
        no_subsetting = bool(fs_type & NO_SUBSETTING)
        # Per OpenType OS/2 spec, low 4 bits are interpreted by most-permissive bit set
        restricted_embedding = ((fs_type & 0x000F) == RESTRICTED_EMBEDDING) or bool(
            fs_type & BITMAP_ONLY_EMBEDDING
        )
        outline_type = "cff" if ("CFF " in font or "CFF2" in font) else "truetype"

        static_font, is_vf_instantiated = instantiate_variable_font_if_needed(
            font, args.weight, args.style
        )
        if static_font is not font:
            font.close()
            font = static_font

        cmap = font.getBestCmap() or {}
        cjk_count = count_cjk_codepoints(cmap)
        is_cjk = cjk_count >= 500

        effective_mode = args.mode
        notice_parts: List[str] = []
        if is_vf_instantiated:
            notice_parts.append(f"可变字体已按字重 {args.weight} 静态固化")
        if outline_type == "cff":
            notice_parts.append("OTF/CFF 轮廓已转 WOFF2（网页渲染完全支持）")
        if restricted_embedding:
            notice_parts.append("字体 OS/2.fsType 标记为限制嵌入（仅限本地预览）")

        if effective_mode == "auto":
            if is_cjk and original_size >= args.cjk_threshold_bytes and not no_subsetting:
                effective_mode = "unicode-split"
            else:
                effective_mode = "woff2"
        elif effective_mode == "unicode-split":
            if no_subsetting:
                effective_mode = "woff2"
                notice_parts.append("字体 OS/2.fsType 禁止子集化，已自动切换为整包 WOFF2 压缩")
            elif len(cmap) < 400:
                effective_mode = "woff2"

        files_out: List[Dict[str, object]] = []

        if effective_mode == "woff2":
            data = save_woff2_bytes(font)
            out_name = f"{args.base_name}.woff2"
            out_path = os.path.join(output_dir, out_name)
            with open(out_path, "wb") as fh:
                fh.write(data)
            files_out.append(
                {
                    "file": out_name,
                    "weight": args.weight,
                    "style": args.style,
                    "format": "woff2",
                    "size": len(data),
                    "sha256": sha256_bytes(data),
                }
            )
        else:
            worker_source_path = input_path
            if is_vf_instantiated or (font.flavor is not None):
                fd, temp_static_path = tempfile.mkstemp(prefix="amy-font-static-", suffix=".ttf")
                os.close(fd)
                font.flavor = None
                font.save(temp_static_path)
                worker_source_path = temp_static_path

            buckets = build_buckets(cmap)
            font.close()
            font = None

            tasks = [
                (idx, bucket, worker_source_path, output_dir, args.base_name, args.weight, args.style)
                for idx, bucket in enumerate(buckets)
            ]
            max_workers = max(1, min(int(args.workers or 4), os.cpu_count() or 2, len(tasks)))
            raw_results: List[Dict[str, object]] = []
            if max_workers > 1 and len(tasks) >= 4:
                with ProcessPoolExecutor(max_workers=max_workers) as executor:
                    for item in executor.map(_subset_chunk_worker, tasks):
                        if item is not None:
                            raw_results.append(item)
            else:
                for task in tasks:
                    item = _subset_chunk_worker(task)
                    if item is not None:
                        raw_results.append(item)

            raw_results.sort(key=lambda item: int(item["idx"]))
            for item in raw_results:
                item.pop("idx", None)
                files_out.append(item)

        total_opt = sum(int(item["size"]) for item in files_out)
        avg_chunk = int(total_opt / len(files_out)) if files_out else 0
        result = {
            "ok": True,
            "strategy": effective_mode,
            "outlineType": outline_type,
            "isCjk": is_cjk,
            "cjkGlyphCount": cjk_count,
            "totalGlyphCount": len(cmap),
            "isVariableInstantiated": is_vf_instantiated,
            "fsType": fs_type,
            "noSubsetting": no_subsetting,
            "restrictedEmbedding": restricted_embedding,
            "originalSize": original_size,
            "optimizedSize": total_opt,
            "chunkCount": len(files_out),
            "avgChunkSize": avg_chunk,
            "notice": "；".join(notice_parts) if notice_parts else "",
            "files": files_out,
        }
        # ensure_ascii=True guarantees 100% pure ASCII stdout regardless of Windows cp936/GBK pipes
        sys.stdout.write(json.dumps(result, ensure_ascii=True))
        return 0
    finally:
        if font is not None:
            try:
                font.close()
            except Exception:
                pass
        if temp_static_path and os.path.exists(temp_static_path):
            try:
                os.remove(temp_static_path)
            except Exception:
                pass


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        sys.stderr.write(f"font-convert error: {exc}\n")
        raise SystemExit(1)
