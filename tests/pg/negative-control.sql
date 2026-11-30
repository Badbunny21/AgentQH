-- Negative control for tests/pg/run.sh --self-test.
-- This assertion fails on purpose. The runner must report failure, exit
-- nonzero and never print a success line when this file is part of the run.
select public.isolation_ok('negative_control_intentional_failure', false, 'intentional failure: proves the runner reports failures');
