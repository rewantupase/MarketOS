from fastapi import APIRouter
from redis import Redis
from redis.exceptions import RedisError

from app.config import get_settings

router = APIRouter()


@router.get("/health")
def health() -> dict[str, str]:
    redis_status = "not_configured"
    try:
        client = Redis.from_url(get_settings().redis_url, socket_connect_timeout=0.25, socket_timeout=0.25)
        redis_status = "connected" if client.ping() else "unavailable"
    except RedisError:
        redis_status = "unavailable"
    except Exception:
        redis_status = "unavailable"
    return {
        "status": "ok",
        "service": "marketos-api",
        "redis": redis_status,
    }
