import math
from typing import Optional


def _wilson_interval(successes: int, trials: int, z: float = 1.96) -> dict[str, float]:
    if trials <= 0:
        return {"lower": 0.0, "upper": 0.0}
    proportion = successes / trials
    denominator = 1 + z * z / trials
    centre = (proportion + z * z / (2 * trials)) / denominator
    margin = z * math.sqrt(proportion * (1 - proportion) / trials + z * z / (4 * trials * trials)) / denominator
    return {"lower": max(0.0, centre - margin), "upper": min(1.0, centre + margin)}


def two_proportion_comparison(
    *,
    control_count: int,
    control_conversions: int,
    treatment_count: int,
    treatment_conversions: int,
) -> dict:
    if control_count <= 0 or treatment_count <= 0:
        raise ValueError("Sample sizes must be positive")
    if control_conversions > control_count or treatment_conversions > treatment_count:
        raise ValueError("Conversions cannot exceed sample size")
    control_rate = control_conversions / control_count
    treatment_rate = treatment_conversions / treatment_count
    uplift = treatment_rate - control_rate
    relative = uplift / control_rate if control_rate else None

    pooled = (control_conversions + treatment_conversions) / (control_count + treatment_count)
    variance = pooled * (1 - pooled) * (1 / control_count + 1 / treatment_count)
    if variance == 0:
        z_score = 0.0
        p_value = 1.0
    else:
        z_score = uplift / math.sqrt(variance)
        p_value = 2 * (1 - 0.5 * (1 + math.erf(abs(z_score) / math.sqrt(2))))
    pooled_ci = _wilson_interval(treatment_conversions - control_conversions if False else treatment_conversions, treatment_count)
    raw_ci = {
        "lower": uplift - 1.96 * math.sqrt(
            control_rate * (1 - control_rate) / control_count
            + treatment_rate * (1 - treatment_rate) / treatment_count
        ),
        "upper": uplift + 1.96 * math.sqrt(
            control_rate * (1 - control_rate) / control_count
            + treatment_rate * (1 - treatment_rate) / treatment_count
        ),
    }
    raw_ci["lower"] = max(-1.0, raw_ci["lower"])
    raw_ci["upper"] = min(1.0, raw_ci["upper"])

    adequate = control_count >= 100 and treatment_count >= 100
    if adequate:
        adequacy = "adequate_for_exploratory_two_proportion_test"
    elif control_count >= 30 and treatment_count >= 30:
        adequacy = "small_sample_use_with_caution"
    else:
        adequacy = "insufficient_for_reliable_inference"
    significant = p_value < 0.05 and adequate != "insufficient_for_reliable_inference"
    interpretation = (
        "The treatment and control differences are statistically significant under a two-proportion test."
        if significant
        else "The observed difference is not statistically significant under the available sample and test assumptions."
    )
    return {
        "control_rate": control_rate,
        "treatment_rate": treatment_rate,
        "absolute_uplift": uplift,
        "relative_uplift": relative,
        "confidence_interval_95": raw_ci,
        "p_value": p_value,
        "statistically_significant": significant,
        "sample_size_adequacy": adequacy,
        "interpretation": interpretation,
        "z_score": z_score,
    }
