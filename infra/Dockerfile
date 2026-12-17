# Build from repository root:
#   docker build --platform linux/amd64 --provenance=false --sbom=false \
#     -f infra/Dockerfile -t shaadi-solver:latest .
#
# --provenance=false prevents BuildKit from emitting an OCI image index manifest
# that AWS Lambda rejects on ECR deployment.

FROM public.ecr.aws/lambda/python:3.12

COPY solver/requirements.txt ${LAMBDA_TASK_ROOT}/requirements.txt
RUN pip install --no-cache-dir -r ${LAMBDA_TASK_ROOT}/requirements.txt

COPY solver/models.py ${LAMBDA_TASK_ROOT}/
COPY solver/seed_wedding.py ${LAMBDA_TASK_ROOT}/
COPY solver/diff.py ${LAMBDA_TASK_ROOT}/
COPY solver/solver.py ${LAMBDA_TASK_ROOT}/
COPY solver/handler.py ${LAMBDA_TASK_ROOT}/

# Default command; override per Lambda in infra/template.yaml ImageConfig.Command:
# - handler.validate_constraints_handler
# - handler.solve_seating_handler
# - handler.diagnose_and_relax_handler
# - handler.compute_diff_and_save_handler
CMD ["handler.solve_seating_handler"]
