"""Contended final conference seat, funding award and held Class seat."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import subprocess
from verify_schema import run

def uid(n: int) -> str:
    return f"00000000-0000-4000-8000-{n:012x}"

def race(database: str, statements: list[str], expected: str) -> None:
    barrier = Barrier(len(statements))
    def worker(statement: str):
        barrier.wait(timeout=10)
        return subprocess.run(
            ["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", database, "-f", "-"],
            input="BEGIN; SET LOCAL lock_timeout='8s'; " + statement +
                  " SELECT pg_sleep(0.4); COMMIT;",
            text=True, capture_output=True, timeout=20, check=False,
        )
    with ThreadPoolExecutor(max_workers=len(statements)) as pool:
        results = list(pool.map(worker, statements))
    ok = [r for r in results if r.returncode == 0]
    rejected = [r for r in results if r.returncode != 0 and expected in r.stderr]
    if len(ok) != 1 or len(rejected) != 1:
        raise SystemExit(f"concurrency failed {expected}: " +
                         repr([(r.returncode, r.stderr) for r in results]))
    print("concurrency passed: " + expected)

def run_concurrency(database: str) -> None:
    # The first conference slot was cancelled in cross_domain.sql and has one seat.
    slot = uid(0x1113)
    race(database, [
        f"INSERT INTO conference_bookings(id,slot_id,booker_id,learner_id,state) VALUES ('{uid(0x1401)}','{slot}','{uid(14)}','{uid(11)}','booked');",
        f"INSERT INTO conference_bookings(id,slot_id,booker_id,learner_id,state) VALUES ('{uid(0x1402)}','{slot}','{uid(11)}','{uid(11)}','booked');",
    ], "conference capacity exceeded")
    assert run(f"SELECT count(*) FROM conference_bookings WHERE slot_id='{slot}' AND state='booked';", database).strip() == "1"
    award = uid(0x1134)
    race(database, [
        f"INSERT INTO funding_allocations(id,award_id,deployment_id,amount) VALUES ('{uid(0x1403)}','{award}','{uid(9)}',200);",
        f"INSERT INTO funding_allocations(id,award_id,deployment_id,amount) VALUES ('{uid(0x1404)}','{award}','{uid(9)}',200);",
    ], "allocation exceeds funding award")
    assert run(f"SELECT sum(amount)=400 FROM funding_allocations WHERE award_id='{award}';", database).strip() == "t"

    reservation = uid(0x1523)
    race(database, [
        f"SELECT claim_class_seat('{reservation}','{uid(11)}','{uid(0x1502)}','{uid(0x1524)}','noncredit');",
        f"SELECT claim_class_seat('{reservation}','{uid(11)}','{uid(0x1502)}','{uid(0x1525)}','noncredit');",
    ], "reservation already consumed")
    assert run(f"SELECT count(*) FROM class_enrollments WHERE class_id='{uid(0x1520)}';", database).strip() == "1"
    assert run(f"SELECT count(*) FROM seat_reservations sr JOIN class_enrollments ce ON ce.id=sr.class_enrollment_id WHERE sr.id='{reservation}' AND sr.state='consumed' AND ce.state='active';", database).strip() == "1"

    benefit = uid(0x1136)
    race(database, [
        f"INSERT INTO learner_benefit_entries(id,benefit_id,enrollment_id,kind,quantity,request_key,occurred_at) VALUES ('{uid(0x1d10)}','{benefit}','{uid(17)}','consume',2,'{uid(0x1d10)}',clock_timestamp());",
        f"INSERT INTO learner_benefit_entries(id,benefit_id,enrollment_id,kind,quantity,request_key,occurred_at) VALUES ('{uid(0x1d11)}','{benefit}','{uid(17)}','consume',2,'{uid(0x1d11)}',clock_timestamp());",
    ], "benefit balance exhausted")
    assert run(f"SELECT learner_benefit_remaining('{benefit}','infinity')=1;", database).strip() == "t"
